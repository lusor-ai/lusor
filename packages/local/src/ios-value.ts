/**
 * Parse the value field of an iOS compressed tree line after its geometry.
 *
 * The driver writes identifier, label and placeholderValue first, followed by
 * an unquoted value and optional trailing state markers. Commas are ordinary
 * value text, not delimiters. The wire format cannot distinguish literal text
 * ending in a state marker from that marker itself.
 */
const REFERENCE_TAIL = / · e\d+(?: \((?:same row |remaining copy|one of the copies)[^)]*\))?(?: twin\?)?(?: partial)?(?: · opened: .*)?$/;
const STATE_TAIL = /(?:, Selected)?(?:, Disabled)?(?:, (?:Keyboard Focused|Focused))?$/;
const LEADING_ATTRIBUTE = /^(?:, )?(?:identifier|label|placeholderValue): '(?:\\.|[^\\])*?'(?=, (?:identifier|label|placeholderValue|value): |$)/;
const QUOTED_VALUE = /^'((?:[^'\\]|\\.)*)'$/;

export function parseIosTreeValue(attributes: string): string | undefined {
  let rest = attributes.trim().replace(REFERENCE_TAIL, "").replace(STATE_TAIL, "");
  // Skip quoted attributes before looking for value: a label can contain the
  // literal words "value: " without reporting a separate value field.
  for (;;) {
    const match = LEADING_ATTRIBUTE.exec(rest);
    if (!match) break;
    rest = rest.slice(match[0].length);
  }
  const field = /^(?:, )?value: (.*)$/.exec(rest);
  if (!field) return undefined;
  const raw = field[1]!.trim();
  return (QUOTED_VALUE.exec(raw)?.[1] ?? raw).trim();
}
