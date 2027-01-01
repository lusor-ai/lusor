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

  test.each([
    ["已售1.2万件", 12000], ["0.14萬", 1400], ["2.3亿次", 230000000], ["−3.5万円", -35000],
    ["1億2,000万円", 120000000], ["3億 5萬", 300050000], ["3万5千円", 35000],
    ["2万亿元", 2000000000000], ["2千萬", 20000000], ["5百万円", 5000000], ["1万 2万", 20000], ["1.2万", 1.2],
  ])("Chinese and Japanese units: %s shows %d", (text, value) => {
    expect(shows(text, value)).toBe(true);
  });

  test.each([
    ["1.2万", 20000], ["1.2万", 120000], ["1億2,000万", 100000000], ["1億2,000万", 20000000],
    ["1万 2万", 30000], ["2万 1亿", 100020000], ["1億\n2万", 100020000], ["1억 2万", 100020000],
    ["3千米", 3000], ["3千克", 3000], ["3万元 5千元", 35000], ["2千万", 2000], ["2万亿元", 20000], ["3万 5千克", 35000],
  ])("Chinese and Japanese units: %s does not show %d", (text, value) => {
    expect(shows(text, value)).toBe(false);
  });

  test.each(["1亿 2万亿", "1億 2萬億"])("keeps adjacent large amounts separate in %s", (text) => {
    const numbers = new ShownNumbers(text);
    expect(numbers.has(100000000)).toBe(true);
    expect(numbers.has(2000000000000)).toBe(true);
    expect(numbers.has(100020000)).toBe(false);
  });

  test.each(["1百万亿", "1百萬億"])("does not verify a partial unit or an empty amount in %s", (text) => {
    const numbers = new ShownNumbers(text);
    expect(numbers.has(0)).toBe(false);
    expect(numbers.has(1000000)).toBe(false);
  });

  test.each([
    ["₹2.5 lakh", 250000], ["₹12.5 Lakh", 1250000], ["₹5.99 Lakh onwards", 599000], ["Rs. 85.5 Lac", 8550000], ["3 lakhs", 300000], ["2 lacs", 200000],
    ["3 crore", 30000000], ["2 crores", 20000000], ["₹1,00,000 crore", 1000000000000],
    ["₹1 crore 20 lakh", 12000000], ["₹85 L", 8500000], ["Rs 7.5L", 750000], ["-₹2 lakh", -200000], ["₹2.5 lakh", 2.5],
    ["2 lakh 3 lakh", 200000], ["2 lakh 3 lakh", 300000], ["₹5.99 - 9.99 Lakh", 999000],
    ["₹1 Cr 20 L", 12000000], ["₹1Cr 20L", 12000000], ["1 crore 200 lakh", 30000000], ["₹1 crore 2 crore", 20000000],
    ["₹500 Cr", 500], ["Rs. 1,250.00 Cr", 1250], ["500 CR", 500], ["₹1.2 Cr", 1.2],
  ])("%s shows %d in Indian units", (text, value) => {
    expect(shows(text, value)).toBe(true);
  });

  test.each([
    ["₹2.5 lakh", 25000], ["₹2.5 lakh", 2500000], ["2 lakh 3 lakh", 500000], ["20 lakh 1 crore", 12000000],
    ["1 crore\n20 lakh", 12000000], ["5 L bottle", 500000], ["2 hours 5 L", 500000], ["₹20 Lunch", 2000000], ["3 Creams", 30000000],
    ["₹1 crore 20 lakh", 10000000], ["₹1 Cr 20 L", 10000000], ["₹1 Cr 20 L", 2000000],
    ["2 lakh 50 thousand", 200000], ["1 crore 20 lakh 50 thousand", 12000000], ["1 crore 20 lakh 50 thousand", 10000000],
    ["₹1 Cr 20 L 50 thousand", 12000000], ["₹1 Cr 20 L 50 thousand", 10000000], ["₹1 Cr 20 L 50 thousand", 2000000], ["₹2 L 50 K", 200000],
    ["5 200 lakh", 20000000], ["1\u202f000 lakh", 0], ["1\u00a0000 lakh", 0], ["1\u202f000 crore", 0], ["1'000 lakh", 0], ["5\u202f200 lakh", 20000000],
    ["1 crore 1\u202f000 lakh", 10000000],
    ["₹500 Cr", 5000000000], ["Rs. 1,250.00 Cr", 12500000000], ["500 CR", 5000000000], ["₹1.2 Cr", 12000000], ["₹0.14Cr", 1400000],
  ])("%s does not show %d in Indian units", (text, value) => {
    expect(shows(text, value)).toBe(false);
  });

  test.each([
    ["1.2M views", 1200000], ["12.3K likes", 12300], ["12.3k likes", 12300], ["2.3B views", 2300000000], ["1.14M views", 1140000], ["1,234K followers", 1234000],
    ["45.6M monthly listeners", 45600000], ["12K global ratings", 12000], ["5K+ bought in past month", 5000], ["1M+ Downloads", 1000000],
    ["**Likes**: 12.3K", 12300], ["Views: 1.2M", 1200000], ["Lofi beats - 10 minutes - 1.2M views - 2 years ago", 1200000],
    ["$4.5M", 4500000], ["$12k", 12000], ["€1.2B", 1200000000], ["₹50K", 50000], ["Rs. 50K", 50000], ["-$5K", -5000],
    ["1.2 million views", 1200000], ["1.2 Million", 1200000], ["12 thousand", 12000], ["8 billion people", 8000000000],
    ["2 million 3 million", 2000000], ["2 million 3 million", 3000000], ["5m 500K views", 500000], ["1.2M views", 1.2], ["$4.5M", 4.5],
  ])("English units: %s shows %d", (text, value) => {
    expect(shows(text, value)).toBe(true);
  });

  test.each([
    ["1.2M views", 12000000], ["1.2M views", 1200], ["1.2M views", 2000000], ["12.3K", 12300], ["4K video", 4000], ["10K run", 10000], ["18K gold", 18000],
    ["5M cable", 5000000], ["5m ago", 5000000], ["John 5m Likes", 5000000], ["5m Like Comment Share", 5000000], ["$5m", 5000000],
    ["$20 M", 20000000], ["$20 M reviews", 20000000], ["$20 K-Cup pods", 20000], ["$5Kg", 5000], ["12.3K viewsonic", 12300], ["5Kviews2", 5000],
    ["1.2M\nviews", 1200000], ["1,2K views", 2000], ["1\u202f000K views", 0],
    ["2 million 500 thousand", 2000000], ["2 million 500 thousand", 500000], ["2 million 500K", 2000000], ["2 million 500K views", 2000000],
    ["2 million 500K views", 500000], ["1 billion 20M views", 1000000000], ["1 billion 20M views", 20000000],
    ["1 billion 500K views", 1000000000], ["1 billion 500K views", 500000], ["2 lakh 50K views", 50000],
    ["2 billion 500 million", 2000000000], ["2 billion 500 million", 500000000], ["2 lakh 50 thousand", 50000], ["₹1 Cr 20 L 50 thousand", 50000],
  ])("English units: %s does not show %d", (text, value) => {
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
    expect(shows(`${"9".repeat(305)} crore`, Number.POSITIVE_INFINITY)).toBe(false);
    expect(shows(`${"9".repeat(305)} billion`, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
