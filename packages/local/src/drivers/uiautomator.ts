import type { Bounds, StructuredNode } from "@lusor/format";

export interface ScreenSize {
  width: number;
  height: number;
}

// Android writes an attribute in single quotes when its value contains a double quote.
const TAG_ATTRS = String.raw`(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*`;
const TAG = new RegExp(String.raw`<(\/?)(hierarchy|node)(${TAG_ATTRS})\s*(\/?)>`, "g");
const WINDOW_TAG = new RegExp(String.raw`<(\/?)(window|hierarchy)(${TAG_ATTRS})\s*(\/?)>`, "g");
const ROOT_NODE = new RegExp(String.raw`<node(${TAG_ATTRS})\s*\/?>`);
const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;
const ENTITY = /&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g;
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(value: string): string {
  return value.replace(ENTITY, (entity: string, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name];
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return dec ? String.fromCodePoint(Number(dec)) : entity;
  });
}

function attributes(raw: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, key, double, single] of raw.matchAll(ATTR)) out.set(key, decode(double ?? single));
  return out;
}

interface WindowTree {
  id: string;
  parentId: string | undefined;
  layer: number;
  type: string | undefined;
  pkg: string | undefined;
  xml: string;
}

/** Keep the active tree and its attached application popups on the default display. */
export function activeWindowXml(dump: string): string | undefined {
  // Older versions can ignore --windows. Accept only a single hierarchy in that case.
  const document = dump.replace(/^\s*(?:<\?xml[^>]*>\s*)?/, "");
  if (document.startsWith("<hierarchy")) {
    const end = document.indexOf("</hierarchy>");
    if (end < 0 || document.includes("<hierarchy", 1)) return undefined;
    return document.slice(0, end + "</hierarchy>".length);
  }
  if (!document.startsWith("<displays>") || !document.includes("</displays>")) return undefined;
  const display = /<display\s+id="0"\s*>([\s\S]*?)<\/display>/.exec(document)?.[1];
  if (!display) return undefined;

  // Android emits a popup both at the top level and inside its parent, before the parent's
  // hierarchy. Only the nested copy proves ownership, even if two activities share a package.
  let active: WindowTree | undefined;
  const children = new Map<string, WindowTree>();
  const stack: Map<string, string>[] = [];
  let start: number | undefined;
  for (const match of display.matchAll(WINDOW_TAG)) {
    const [, closing, tag, raw, selfClosing] = match;
    if (selfClosing) continue;
    if (tag === "window") {
      if (start !== undefined || (closing && !stack.length)) return undefined;
      if (closing) stack.pop();
      else stack.push(attributes(raw!));
    } else if (!closing) {
      if (start !== undefined) return undefined;
      start = match.index;
    } else {
      if (start === undefined) return undefined;
      const xml = display.slice(start, match.index + match[0].length);
      start = undefined;
      const window = stack.at(-1);
      const id = window?.get("id");
      const parent = stack.at(-2);
      const isActive = window?.get("active") === "true";
      if (!window || !id || (!isActive && parent?.get("active") !== "true")) continue;
      const root = ROOT_NODE.exec(xml);
      if (!root) continue;
      const tree = {
        id,
        parentId: parent?.get("id"),
        layer: Number(window.get("layer")),
        type: window.get("type"),
        pkg: attributes(root[1]!).get("package"),
        xml,
      };
      if (isActive) {
        if (active && active.id !== id) return undefined;
        active = tree;
      } else {
        children.set(id, tree);
      }
    }
  }
  if (stack.length || start !== undefined) return undefined;
  if (!active?.pkg || active.type !== "TYPE_APPLICATION") return active?.xml;
  const overlays = [...children.values()].filter((tree) => tree.parentId === active.id && tree.type === "TYPE_APPLICATION" &&
    tree.layer > active.layer && tree.pkg === active.pkg);
  return active.xml + overlays.sort((a, b) => a.layer - b.layer).map((tree) => tree.xml).join("");
}

function parseBounds(raw: string | undefined): Bounds | null {
  const m = raw ? BOUNDS.exec(raw) : null;
  return m ? { left: Number(m[1]), top: Number(m[2]), right: Number(m[3]), bottom: Number(m[4]) } : null;
}

function visibilityPct(b: Bounds, screen: ScreenSize): number {
  const area = (b.right - b.left) * (b.bottom - b.top);
  const w = Math.min(b.right, screen.width) - Math.max(b.left, 0);
  const h = Math.min(b.bottom, screen.height) - Math.max(b.top, 0);
  if (area <= 0 || w <= 0 || h <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((w * h * 100) / area)));
}

const orNull = (value: string | undefined): string | null => (value ? value : null);

export function uiautomatorRotation(xml: string): number {
  return Number(/<hierarchy\b[^>]*\brotation="(\d)"/.exec(xml)?.[1] ?? 0);
}

export function uiautomatorPackage(xml: string, screen: ScreenSize): string {
  const counts = new Map<string, number>();
  let systemUiCount = 0;
  for (const m of xml.matchAll(TAG)) {
    const [, closing, tag, raw] = m;
    if (tag !== "node" || closing) continue;
    const a = attributes(raw ?? "");
    const bounds = parseBounds(a.get("bounds"));
    if (!bounds || visibilityPct(bounds, screen) <= 0) continue;
    const pkg = (a.get("package") ?? "").trim();
    if (!pkg || pkg === "android") continue;
    if (pkg === "com.android.systemui") {
      systemUiCount += 1;
      continue;
    }
    counts.set(pkg, (counts.get(pkg) ?? 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [pkg, count] of counts) {
    if (count > bestCount) {
      best = pkg;
      bestCount = count;
    }
  }
  return best || (systemUiCount > 0 ? "com.android.systemui" : "");
}

export function parseUiautomatorXml(xml: string, screen: ScreenSize): StructuredNode[] {
  const nodes: StructuredNode[] = [];
  const kept: boolean[] = [];
  let depth = -1;
  for (const m of xml.matchAll(TAG)) {
    const [, closing, tag, raw, selfClosing] = m;
    if (tag !== "node") continue;
    if (closing) {
      depth -= 1;
      continue;
    }
    depth += 1;
    const a = attributes(raw ?? "");
    const bounds = parseBounds(a.get("bounds"));
    const visible = bounds ? visibilityPct(bounds, screen) : 0;
    const drawingOrder = Number(a.get("drawing-order"));
    if (depth >= 0) kept[depth] = bounds !== null && visible > 0;
    if (bounds && visible > 0) {
      const flag = (name: string) => a.get(name) === "true";
      const password = flag("password");
      const hint = password ? undefined : a.get("hint");
      nodes.push({
        stable_id: `node_${String(nodes.length + 1).padStart(3, "0")}`,
        class_name: a.get("class") || "unknown",
        resource_id: orNull(a.get("resource-id")),
        text: password ? null : orNull(a.get("text")),
        content_desc: password ? null : orNull(a.get("content-desc")),
        ...(hint ? { hint } : {}),
        bounds,
        depth: Math.max(depth, 0),
        visibility_pct: visible,
        flags: {
          clickable: flag("clickable"),
          focusable: flag("focusable"),
          checkable: flag("checkable"),
          scrollable: flag("scrollable"),
          long_clickable: flag("long-clickable"),
          focused: flag("focused"),
          enabled: flag("enabled"),
          checked: flag("checked"),
          selected: flag("selected"),
          ...(password ? { password: true } : {}),
        },
        // Paint order only compares siblings, so a node whose parent was dropped has none to report.
        ...(depth > 0 && kept[depth - 1] && Number.isInteger(drawingOrder) && drawingOrder > 0 ? { drawing_order: drawingOrder } : {}),
      });
    }
    if (selfClosing) depth -= 1;
  }
  return nodes;
}
