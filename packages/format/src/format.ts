/**
 * `formatElements` — render a `StructuredNode[]` into the LLM-facing
 * tree string.
 *
 * `verbosity: 'default'` renders one line per node ending in `[L,T][R,B]`
 * bounds. Display text is a JSON string, so an observed line break reads
 * as `\n`, and editable text is capped with an explicit marker.
 *
 * `'compact'` and `'full'` are opt-in tiers with their own line shapes.
 *
 * Filtering with `only !== 'all'` runs **before** index assignment, so
 * the `[N]` numbering in the rendered string corresponds 1:1 with the
 * returned `interactive[]` array.
 */

import type {
  StructuredNode,
  FormatOptions,
  FormatResult,
  InteractiveElement,
  Verbosity,
} from './types.js';
import { sanitizeForPrompt } from './sanitize.js';
import { isActionable, isInteractive, isEditable, filterByType } from './filter.js';

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** "android.widget.EditText" → "EditText". */
function shortClassName(className: string): string {
  const idx = className.lastIndexOf('.');
  return idx === -1 ? className : className.slice(idx + 1);
}

/** "com.app:id/search_box" → "search_box". */
function shortResourceId(resourceId: string): string {
  const idx = resourceId.lastIndexOf('/');
  return idx === -1 ? resourceId : resourceId.slice(idx + 1);
}

const LABEL_CONTENT = /[^\s\u200B]/;

/**
 * Display-text priority chain:
 *   text > content_desc > "" (resource_id / class_name are already in
 *   the line as attributes, so we deliberately do not repeat them).
 *
 * Each candidate is sanitised before being returned.
 */
function displayText(node: StructuredNode): string {
  if (node.text && LABEL_CONTENT.test(node.text)) {
    return sanitizeForPrompt(node.text);
  }
  if (node.content_desc && LABEL_CONTENT.test(node.content_desc)) {
    return sanitizeForPrompt(node.content_desc);
  }
  return '';
}

/**
 * On/off markers, rendered after the display text.
 *
 *   ` Checked` / ` Unchecked`  on checkable nodes that report `checked`
 *   ` Selected`                when `selected` is true
 *   ` Disabled`                on an actionable node (`isActionable`) with `enabled=false`
 *   ` Value C (min A, max B)`  on nodes that report a `range`
 *
 * Each marker needs its optional field. A node without the field gets no
 * marker, so absent stays "not reported" rather than reading as off. The
 * markers sit before the bounds so every `[L,T][R,B]`-terminated line regex
 * still matches.
 */
/**
 * The grammar of what `stateMarkers` can emit, in its order, as a RegExp source with no capturing
 * groups. Readers of a rendered tree (element-ids, judge-steering) embed it so a line with any marker combination still
 * parses. Keep it in step with `stateMarkers`.
 */
export const STATE_MARKERS_SOURCE =
  String.raw`(?: (?:Checked|Unchecked))?(?: Selected)?(?: Disabled)?(?: Value [^ ()]+ \(min [^ ()]+, max [^ ()]+\))?`;

function stateMarkers(node: StructuredNode): string {
  const f = node.flags;
  let out = '';
  if (f.checkable && typeof f.checked === 'boolean') {
    out += f.checked ? ' Checked' : ' Unchecked';
  }
  if (f.selected === true) out += ' Selected';
  // An actionable control the app has disabled (greyed out) is shown, not silently left unnumbered.
  if (f.enabled === false && isActionable(node)) out += ' Disabled';
  // Slider/progress value, so 100% can be told from the maximum.
  if (node.range) {
    const { current, min, max } = node.range;
    out += ` Value ${current} (min ${min}, max ${max})`;
  }
  return out;
}

// The budget includes the quotes and incomplete marker, not just the prefix.
const EDITABLE_TEXT_LIMIT = 2048;
const INCOMPLETE = '…[truncated]';
const TEXT_LEGEND = 'Text escapes: \\n = real LF line break; \\\\n = literal backslash-n; \\r = CR (JSON string escapes).';

/** Single-line JSON strings: never confuse an observed LF with a literal backslash-n. */
function shownText(node: StructuredNode): string {
  const text = displayText(node);
  if (!text) return '';
  const quoted = JSON.stringify(text);
  if (!isEditable(node) || quoted.length <= EDITABLE_TEXT_LIMIT) return quoted;
  // Redaction runs before formatting. Treat every supported marker form as one token,
  // just like an escaped Unicode character, so a cut cannot leave a fragment of either.
  let prefix = '';
  for (const [token] of text.matchAll(/\[(?:REDACTED:[^\]]*|redacted \d+)\]|⟦\d+⟧|([\uE000-\uF8FF])\1|./gsu)) {
    const escaped = JSON.stringify(token).slice(1, -1);
    if (prefix.length + escaped.length + INCOMPLETE.length + 2 > EDITABLE_TEXT_LIMIT) break;
    prefix += escaped;
  }
  return `"${prefix}${INCOMPLETE}"`;
}

// ─── Per-verbosity line formatters ─────────────────────────────────────────────

/** Format an optional short resource_id attribute without letting `"` break the attribute delimiter. */
function formatIdAttr(resourceId: string | null | undefined): string {
  if (!resourceId || resourceId.length === 0) return '';
  return ` id="${sanitizeForPrompt(shortResourceId(resourceId)).replace(/"/g, '&quot;')}"`;
}

/**
 * `verbosity: 'default'` — indented tree line, with JSON-escaped observed text.
 *
 * Line shape:
 *
 *   `{indent}{prefix}<{class_short}{id_attr} />{text_part}{bounds_str}`
 *
 * where
 *
 *   indent      = "    ".repeat(depth)
 *   prefix      = `[N]` for interactive nodes, else ""
 *   class_short = sanitizeForPrompt(short class name)
 *   id_attr     = ` id="<sanitised short resource id>"` or "" if absent
 *   text_part   = ` "<display text>"` (JSON string escapes) or "" if empty
 *   state       = ` Checked` / ` Unchecked` / ` Selected`, ` Disabled` or ""
 *   bounds_str  = `  [L,T][R,B]`  (two spaces before the bracket — yes, two)
 */
function formatLineDefault(
  node: StructuredNode,
  prefix: string,
): string {
  const indent = '    '.repeat(node.depth);
  const classShort = sanitizeForPrompt(shortClassName(node.class_name));

  const idAttr = formatIdAttr(node.resource_id);

  const text = shownText(node);
  const textPart = text.length === 0 ? '' : ` ${text}`;

  const { left, top, right, bottom } = node.bounds;
  const boundsStr = `  [${left},${top}][${right},${bottom}]`;

  return `${indent}${prefix}<${classShort}${idAttr} />${textPart}${stateMarkers(node)}${boundsStr}`;
}

/**
 * `verbosity: 'compact'` — flat, only interactive nodes, no indentation,
 * no resource_id, bounds collapsed to a centre point.
 *
 * Shape:  `[N] ClassShort "text" @cx,cy`
 *
 * Designed for "what's clickable next" prompts where the agent only
 * needs the option list, not the spatial layout. Roughly 60–70% fewer
 * tokens than `'default'` on typical Android screens.
 *
 * **Non-interactive nodes are dropped** in this tier — that's the
 * trade-off for the token saving. Use `'default'` if you need spatial
 * context.
 */
function formatLineCompact(
  node: StructuredNode,
  prefix: string,
): string {
  const classShort = sanitizeForPrompt(shortClassName(node.class_name));
  const text = shownText(node);
  const textPart = text.length === 0 ? '' : ` ${text}`;

  const cx = Math.round((node.bounds.left + node.bounds.right) / 2);
  const cy = Math.round((node.bounds.top + node.bounds.bottom) / 2);

  // Defensive guard: an empty `prefix` would emit a stray leading space.
  // `formatElements` currently pre-filters `compact` output to interactive
  // nodes (so prefix is always `[N]`), but make the invariant explicit
  // here so future call sites can't silently produce malformed lines.
  const state = stateMarkers(node);
  return prefix
    ? `${prefix} ${classShort}${textPart}${state} @${cx},${cy}`
    : `${classShort}${textPart}${state} @${cx},${cy}`;
}

/**
 * `verbosity: 'full'` — `'default'` plus every accessibility flag, the
 * full Android class name, the depth, and visibility percent. Useful
 * for debug timelines and vision-grounded skills that want everything.
 *
 * Shape (single line):
 *
 *   `{indent}{prefix}<ClassShort id="..." class="<FQN>" bounds="[L,T][R,B]" depth=N visibility=P focused=… enabled=… clickable=… focusable=… checkable=… scrollable=… long_clickable=…[ checked=…][ selected=…] /> "text"`
 *
 * (`checked`/`selected` appear only when the device reported them.)
 *
 * The trailing bounds string from `'default'` is intentionally omitted
 * — bounds appear once, inside the tag, as `bounds="..."`.
 */
function formatLineFull(
  node: StructuredNode,
  prefix: string,
): string {
  const indent = '    '.repeat(node.depth);
  const classShort = sanitizeForPrompt(shortClassName(node.class_name));
  const classFull = sanitizeForPrompt(node.class_name);

  const idAttr = formatIdAttr(node.resource_id);

  const text = shownText(node);
  const textPart = text.length === 0 ? '' : ` ${text}`;

  const { left, top, right, bottom } = node.bounds;
  const boundsAttr = `bounds="[${left},${top}][${right},${bottom}]"`;

  const f = node.flags;
  const flagAttrs =
    `focused=${f.focused} enabled=${f.enabled} clickable=${f.clickable} ` +
    `focusable=${f.focusable} checkable=${f.checkable} ` +
    `scrollable=${f.scrollable} long_clickable=${f.long_clickable}` +
    // Additive, only when the device reported them.
    (typeof f.checked === 'boolean' ? ` checked=${f.checked}` : '') +
    (typeof f.selected === 'boolean' ? ` selected=${f.selected}` : '') +
    // Additive slider/progress value.
    (node.range ? ` range=${node.range.current}/${node.range.min}/${node.range.max}` : '');

  return (
    `${indent}${prefix}<${classShort}${idAttr} class="${classFull}" ` +
    `${boundsAttr} depth=${node.depth} visibility=${node.visibility_pct} ` +
    `${flagAttrs} />${textPart}`
  );
}

function lineFormatter(verbosity: Verbosity) {
  switch (verbosity) {
    case 'compact': return formatLineCompact;
    case 'full': return formatLineFull;
    case 'default': return formatLineDefault;
    default:
      verbosity satisfies never;
      return formatLineDefault;
  }
}

/**
 * Render a UI node list into an LLM-facing tree string plus an index
 * map for `tap_element(N)` resolution.
 *
 * @param nodes  Depth-first pre-order node list from one snapshot.
 *               The order is load-bearing — it defines
 *               the rendered tree order and the index numbering.
 * @param opts   Verbosity tier and filter mode. Defaults to
 *               `{ verbosity: 'default', only: 'all' }`.
 *
 * @returns `{ elements, element_count, interactive }`.
 */
export function formatElements(
  nodes: ReadonlyArray<StructuredNode>,
  opts: FormatOptions = {},
): FormatResult {
  const verbosity: Verbosity = opts.verbosity ?? 'default';
  const only = opts.only ?? 'all';
  const formatLine = lineFormatter(verbosity);

  // Apply the `only` filter first so indices match the rendered output.
  const filtered = filterByType(nodes, only);

  // For `compact`, drop non-interactive nodes — they would not get a
  // `[N]` prefix anyway and that tier exists specifically to keep the
  // list focused on actionable choices. Skip the extra pass when
  // `only === 'clickable'` already restricted to interactive nodes.
  const renderList = verbosity === 'compact' && only !== 'clickable'
    ? filtered.filter(isInteractive)
    : filtered;

  const lines: string[] = [];
  const interactive: InteractiveElement[] = [];

  for (const node of renderList) {
    let prefix = '';
    if (isInteractive(node)) {
      const index = interactive.length + 1;
      prefix = `[${index}]`;
      interactive.push({
        index,
        bounds: { ...node.bounds },
        stable_id: node.stable_id,
      });
    }

    lines.push(formatLine(node, prefix));
  }

  return {
    elements: [...(renderList.some((node) => /[\\"\u0000-\u001f]/.test(displayText(node))) ? [TEXT_LEGEND] : []), ...lines].join('\n'),
    element_count: interactive.length,
    interactive,
  };
}
