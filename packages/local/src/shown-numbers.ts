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
const COUNT = `(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?${SPACE}?`;
const GAP = "[ \\t\\u00a0\\u202f]*";
const UNIT_ZEROS: Record<string, number> = { 천: 3, 만: 4, 억: 8, 百: 2, 千: 3, 万: 4, 萬: 4, 亿: 8, 億: 8 };
const HAN_YI = "[百千万萬]?[亿億]";
const HAN_WAN = "[百千]?[万萬](?![亿億])";
const SCALED_PART = new RegExp(`(${COUNT})(천?[만억]|천|${HAN_YI}|${HAN_WAN}|千)`, "g");
// Units only get smaller within one amount: "3만 5천" is one number, "1만 2만" is two.
const KOREAN = new RegExp(
  `(?<!\\d)(?=${COUNT}[천만억])(?:${COUNT}천?억${GAP})?(?:${COUNT}천?만${GAP})?(?:${COUNT}천(?![만억]))?`, "g",
);
// Require a complete first unit. In "1亿 2万亿", the second count starts a new amount.
// Only read 千 after a larger unit, so "3千米" is not a count of 3000.
const HAN = new RegExp(
  `(?<![\\d.])${COUNT}(?:${HAN_YI}(?:${GAP}${COUNT}${HAN_WAN})?|${HAN_WAN})(?:${GAP}${COUNT}千(?![万萬亿億米克瓦]))?`, "g",
);

// INVARIANT: standalone Cr is Indian banking Credit notation and bare L means litres; scale Cr only before lakh/L and L only after rupee or crore/Cr.
const INDIAN_COUNT = `(?:\\d{1,3}(?:,\\d{2,3})*,\\d{3}|\\d+)(?:\\.\\d+)?`;
const CRORE_WORD = "crores?(?![a-z])";
const CRORE_ANY = "(?:crores?|cr)(?![a-z])";
const LAKH = "(?:lakhs?|lacs?)(?![a-z])";
const BARE_L = "l(?![a-z])";
const THOUSAND = "(?:thousand|k)(?![a-z])";
// INVARIANT: do not start inside a grouped number ("000 lakh" in "1 000 lakh") or stop before a smaller trailing unit ("2 lakh 50 thousand").
const INDIAN_START = `(?<![\\d.,'\\u2019])(?<!\\d${SPACE}(?=\\d{3}(?!\\d)))`;
const noSmallerPart = (units: string) => `(?!${GAP}\\d[\\d.,'\\u2019 \\u00a0\\u202f]*(?:${units}))`;
const AFTER_CRORE = noSmallerPart(`${LAKH}|${BARE_L}|${THOUSAND}`);
const AFTER_LAKH = noSmallerPart(THOUSAND);
const INDIAN = new RegExp(
  `${INDIAN_START}(?:(${INDIAN_COUNT})${GAP}(?:${CRORE_ANY}${GAP}(${INDIAN_COUNT})${GAP}(?:${LAKH}|${BARE_L})${AFTER_LAKH}|${CRORE_WORD}${AFTER_CRORE})`
  + `|(${INDIAN_COUNT})${GAP}${LAKH}${AFTER_LAKH}|(?<=(?:₹|(?<![a-z])rs\\.?)${GAP})(${INDIAN_COUNT})${GAP}${BARE_L}${AFTER_LAKH})`, "gi",
);

// INVARIANT: "4K" is also a screen, "5M" a length, "5m" five minutes and "$20 M" a size, so read a letter only when it touches the number and a
// counted noun or a currency sign says what it counts. The words thousand, million and billion need no such help.
const ENGLISH_ZEROS: Record<string, number> = { k: 3, thousand: 3, m: 6, million: 6, b: 9, billion: 9 };
const ENGLISH_COUNT = `(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?`;
const COUNTED = "(?:views|likes|dislikes|followers|following|subscribers|comments|replies|reposts|retweets|shares|saves|posts|plays|listeners|viewers"
  + "|watching|downloads|installs|reviews|ratings|votes|upvotes|members|users|sold|bought)(?![a-z\\d])";
const COUNTED_AFTER = `\\+?${GAP}(?:(?:monthly|total|global|verified|active)${GAP})?${COUNTED}`;
const COUNTED_BEFORE = `(?<![a-z])${COUNTED}\\*{0,2}:\\*{0,2}${GAP}`;
const NOT_AFTER_BILLION = `(?<!billion${GAP})`;
const NOT_AFTER_LARGER_THAN_K = `(?<!(?:billion|million|${CRORE_ANY}|${LAKH}|\\d${GAP}l)${GAP})`;
const ENGLISH_LETTER = new RegExp(
  `${INDIAN_START}(?:(?:(${ENGLISH_COUNT})(b)|${NOT_AFTER_BILLION}(${ENGLISH_COUNT})(m)|${NOT_AFTER_LARGER_THAN_K}(${ENGLISH_COUNT})(k))(?=${COUNTED_AFTER})`
  + `|(?<=(?:${COUNTED_BEFORE}|\\p{Sc}${GAP}|(?<![a-z])rs\\.?${GAP}))(${ENGLISH_COUNT})([kmb])(?![a-z\\d]))`, "giu",
);
// INVARIANT: an amount in several parts ("2 million 500 thousand") is not read at all, because each part alone is a number the screen does not show.
const ENGLISH_WORD = new RegExp(
  `${INDIAN_START}(?:(${ENGLISH_COUNT})${GAP}(billion)(?![a-z])${noSmallerPart(`(?:million|thousand)(?![a-z])|[mk](?![a-z])`)}`
  + `|${NOT_AFTER_BILLION}(${ENGLISH_COUNT})${GAP}(million)(?![a-z])${AFTER_LAKH}`
  + `|${NOT_AFTER_LARGER_THAN_K}(${ENGLISH_COUNT})${GAP}(thousand)(?![a-z]))`, "gi",
);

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

/** "3만 5천" and "3万5千" both show 35000. */
function scaledValue(amount: string): number {
  let total = 0;
  for (const [, count, unit] of amount.matchAll(SCALED_PART)) {
    let zeros = 0;
    for (const character of unit!) zeros += UNIT_ZEROS[character]!;
    // INVARIANT: scale by exponent, not multiplication, because 0.14 * 10000 is 1400.0000000000002.
    total += Number(`${count!.replace(/[^\d.]/g, "")}e${zeros}`);
  }
  return total;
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
    for (const pattern of [KOREAN, HAN]) {
      for (const match of text.matchAll(pattern)) {
        const value = scaledValue(match[0]);
        if (!Number.isFinite(value)) continue;
        this.values.add(value);
        if (NEGATIVE.test(text.slice(Math.max(0, match.index - 6), match.index))) this.values.add(-value);
      }
    }
    for (const match of text.matchAll(INDIAN)) {
      const [, crore, croreLakh, lakh, rupeeLakh] = match;
      const scaled = (count: string | undefined, zeros: number) => (count ? Number(`${count.replace(/,/g, "")}e${zeros}`) : 0);
      const value = scaled(crore, 7) + scaled(croreLakh, 5) + scaled(lakh ?? rupeeLakh, 5);
      if (!Number.isFinite(value)) continue;
      this.values.add(value);
      if (NEGATIVE.test(text.slice(Math.max(0, match.index - 6), match.index))) this.values.add(-value);
    }
    for (const pattern of [ENGLISH_LETTER, ENGLISH_WORD]) {
      for (const match of text.matchAll(pattern)) {
        const [count, unit] = match.slice(1).filter((part): part is string => part !== undefined);
        if (!count || !unit || unit === "m" || unit === "b") continue; // "5m Likes" in a feed is five minutes and a button.
        const zeros = ENGLISH_ZEROS[unit.toLowerCase()];
        if (zeros === undefined) continue;
        const value = Number(`${count.replace(/,/g, "")}e${zeros}`);
        if (!Number.isFinite(value)) continue;
        this.values.add(value);
        if (NEGATIVE.test(text.slice(Math.max(0, match.index - 6), match.index))) this.values.add(-value);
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
