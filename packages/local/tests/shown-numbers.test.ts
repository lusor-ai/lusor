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

  test("rejects non-finite numbers and overflowing digit strings", () => {
    const huge = "9".repeat(310);
    expect(shows("$1,299", Number.NaN)).toBe(false);
    expect(shows("NaN", Number.NaN)).toBe(false);
    expect(shows("$1,299", Number.POSITIVE_INFINITY)).toBe(false);
    expect(shows("$1,299", Number.NEGATIVE_INFINITY)).toBe(false);
    expect(shows(huge, Number.POSITIVE_INFINITY)).toBe(false);
    expect(shows(`-${huge}`, Number.NEGATIVE_INFINITY)).toBe(false);
    expect(shows(`-${huge}`, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
