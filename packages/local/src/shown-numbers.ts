const SPACE = "[ \\u00a0\\u202f]";
const TOKEN = new RegExp(`\\d+(?:(?:[.,'\\u2019]\\d+)|(?:${SPACE}\\d{3}(?!\\d)))*`, "g");
const GROUPED: ReadonlyArray<{ shape: RegExp; group: RegExp }> = [
  { shape: /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/, group: /,/g },
  { shape: /^[1-9]\d?(?:,\d{2})+,\d{3}(?:\.\d+)?$/, group: /,/g },
  { shape: /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/, group: /\./g },
  { shape: /^[1-9]\d{0,2}(?:['\u2019]\d{3})+(?:[.,]\d+)?$/, group: /['\u2019]/g },
  { shape: /^[1-9]\d{0,2}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$/, group: /[ \u00a0\u202f]/g },
];
const NEGATIVE = /[-\u2212(]\s?[^\d\s]{0,3}\s?$/;
const DIALLED = /\+?\(?\d[\d ()-]{5,38}\d/g;
const MIN_DIALLED_DIGITS = 7;

/** The values a written number can stand for. "1.299" is 1.299 or 1299, since the page does not say which way it writes numbers. */
function readings(token: string): number[] {
  const out: number[] = [];
  for (const { shape, group } of GROUPED) {
    if (shape.test(token)) out.push(Number(token.replace(group, "").replace(",", ".")));
  }
  if (/^\d+(?:\.\d+)?$/.test(token)) out.push(Number(token));
  else if (/^\d+,\d+$/.test(token) && out.length === 0) out.push(Number(token.replace(",", ".")));
  if (out.length === 0 || / /.test(token)) {
    for (const part of token.split(out.length === 0 ? /[ \u00a0\u202f]/ : / /)) {
      if (part !== token) out.push(...readings(part));
      else out.push(...(part.match(/\d+/g) ?? []).map(Number));
    }
  }
  return out;
}

/** The numbers a text shows, as values: "$1,299.00" shows 1299, and neither 299 nor 1. */
export class ShownNumbers {
  private readonly values = new Set<number>();
  private readonly dialled = new Set<string>();

  constructor(text: string) {
    for (const match of text.matchAll(TOKEN)) {
      const before = text.slice(Math.max(0, match.index - 6), match.index);
      const values = readings(match[0]);
      if (/(?:^|\D)\.$/.test(before) && /^\d+$/.test(match[0])) values.push(Number(`0.${match[0]}`));
      for (const value of values) {
        if (!Number.isFinite(value)) continue;
        this.values.add(value);
        if (NEGATIVE.test(before) && Number.isFinite(-value)) this.values.add(-value);
      }
    }
    for (const [run] of text.matchAll(DIALLED)) this.dialled.add(run.replace(/\D/g, ""));
  }

  has(value: number): boolean {
    if (!Number.isFinite(value)) return false;
    if (this.values.has(value)) return true;
    const digits = String(value);
    return /^\d+$/.test(digits) && digits.length >= MIN_DIALLED_DIGITS && this.dialled.has(digits);
  }
}
