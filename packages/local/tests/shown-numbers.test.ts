import { describe, expect, test } from "bun:test";
import { ShownNumbers } from "../src/shown-numbers.js";

const shows = (text: string, value: number) => new ShownNumbers(text).has(value);

describe("ShownNumbers", () => {
  test.each([
    ["$5", 5], ["$1,299", 1299], ["$1,299.00", 1299], ["$1,299.90", 1299.9], ["$12,999.50", 12999.5], ["4.0 stars", 4],
    ["62% off", 62], ["| 731", 731], ["1,234,567 views", 1234567], ["0.5 kg", 0.5], [".5 mi", 0.5], ["No.5", 5], ["iPhone15", 15],
    ["₹1,94,990", 194990], ["1.299,90 €", 1299.9], ["19,99 €", 19.99], ["1\u202f299,00 €", 1299], ["1 299 kr", 1299], ["CHF 1'299.00", 1299],
    ["-5°", -5], ["-$5.00", -5], ["(12.50)", -12.5], ["10-20 min", 20], ["12/25/2026", 2026], ["5,10,20", 10], ["2 100 ml bottles", 2],
    ["+1 (415) 555-0100", 14155550100], ["$1,299\u00a0999 sold", 1299], ["4.5/5", 4.5], ["$5.00/mo", 5],
  ])("%s shows %d", (text, value) => {
    expect(shows(text, value)).toBe(true);
  });

  test.each([
    ["$1,299", 299], ["$1,299", 1], ["$1,299", 1.299], ["$999", 99], ["$19.99", 9.99], ["$19.99", 19], ["$129.99", 12999], ["$12,999.00", 12],
    ["₹1,94,990", 94990], ["₹1,94,990", 990], ["1.299,90 €", 90], ["5°", -5], ["no numbers", 0],
  ])("%s does not show %d", (text, value) => {
    expect(shows(text, value)).toBe(false);
  });

  test.each([
    ["1.2만원", 12000], ["4.35만", 43500], ["0.14만", 1400], ["1.2만", 1.2], ["5천원", 5000], ["2천만원", 20000000], ["3억", 300000000], ["3천억원", 300000000000],
    ["3만5천원", 35000], ["3만 5천원", 35000], ["1억 2,000만원", 120000000], ["1억 2천만원", 120000000], ["1억2천만 5천원", 120005000],
    ["-1.2만원", -12000], ["1만 2만", 10000], ["1만 2만", 20000], ["1만 2천만", 20000000], ["5천 3만", 30000], ["5,20만", 200000],
    ["1.14만", 11400], ["2.3억", 230000000], ["-3만 5천원", -35000], ["3만  5천원", 35000], ["3만\t5천원", 35000], ["3만\u00a05천원", 35000],
    ["3만원 5천원", 30000], ["3만원 5천원", 5000], ["5만 남음", 5], ["5만 남음", 50000],
  ])("Korean units: %s shows %d", (text, value) => {
    expect(shows(text, value)).toBe(true);
  });

  test.each([
    ["3만 5천원", 30000], ["1.2만원", 120000], ["1.2만원", 2000], ["1.2만원", -12000], ["1만 2만", 30000], ["1만 2천만", 12000], ["5천 3만", 35000],
    ["조회 1.2만\n5천원", 17000], ["3천억원", 3000],
    ["3만\n5천원", 35000], ["3만, 5천원", 35000], ["3만원 5천원", 35000], ["-3만 5천원", -30000], ["-3만 5천원", -5000], ["12개", 0],
  ])("Korean units: %s does not show %d", (text, value) => {
    expect(shows(text, value)).toBe(false);
  });

  test("rejects non-finite numbers and overflowing digit strings", () => {
    const huge = "9".repeat(310);
    expect(shows("$1,299", Number.NaN)).toBe(false);
    expect(shows("NaN", Number.NaN)).toBe(false);
    expect(shows("$1,299", Number.POSITIVE_INFINITY)).toBe(false);
    expect(shows("$1,299", Number.NEGATIVE_INFINITY)).toBe(false);
    expect(shows(huge, Number.POSITIVE_INFINITY)).toBe(false);
    expect(shows(`-${huge}`, Number.NEGATIVE_INFINITY)).toBe(false);
    expect(shows(`-${huge}`, Number.POSITIVE_INFINITY)).toBe(false);
    expect(new ShownNumbers(`-${"9".repeat(305)}억`)).toEqual(new ShownNumbers(`-${"9".repeat(305)}`));
  });
});
