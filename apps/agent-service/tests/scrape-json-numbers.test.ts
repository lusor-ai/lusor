import { describe, expect, test } from "bun:test";
import { verifiedJson } from "../src/scrape.js";

const schema = {
  type: "object",
  properties: { items: { type: "array", items: { type: "object", properties: { name: { type: "string" }, price: { type: "number" } } } } },
};
const read = (shown: string, price: number) =>
  verifiedJson(schema, { "items[0].name": "Laptop", "items[0].price": price }, `# Shop\n- **Laptop**: ${shown}`);

describe("verifiedJson number fields", () => {
  test.each([["1.2万元", 12000], ["0.14萬", 1400], ["1億2,000万円", 120000000]])("%s verifies the expanded amount only at the correct scale", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price }] }, unverified: [] });
    expect(read(shown, price * 10)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["₹12.5 Lakh", 1250000], ["₹1.2 crore", 12000000], ["₹1 crore 20 lakh", 12000000], ["₹1 Cr 20 L", 12000000]])("%s verifies the Indian amount only at the correct scale", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price }] }, unverified: [] });
    expect(read(shown, price * 10)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["1.2M views", 1200000], ["12.3K likes", 12300], ["45.6M monthly listeners", 45600000], ["$4.5M", 4500000], ["1.2 million views", 1200000]])("%s verifies the English amount only at the correct scale", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price }] }, unverified: [] });
    expect(read(shown, price * 10)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["4K video", 4000], ["5m Likes", 5000000], ["$20 M", 20000000], ["2 million 500 thousand", 2000000]])("%s does not keep %d", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["₹1 Cr 20 L", 10000000], ["1\u202f000 lakh", 0], ["1\u00a0000 lakh", 0]])("%s does not keep part of an Indian amount as %d", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["₹500 Cr", 500, 5000000000], ["Rs. 1,250.00 Cr", 1250, 12500000000], ["500 CR", 500, 5000000000], ["₹1.2 Cr", 1.2, 12000000]])("%s keeps literal %d and rejects crore-scaled %d", (shown, literal, scaled) => {
    expect(read(shown, literal)).toEqual({ json: { items: [{ name: "Laptop", price: literal }] }, unverified: [] });
    expect(read(shown, scaled)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test.each([["$1,299", 1299], ["$1,299.00", 1299], ["$1,299.90", 1299.9], ["1.299,90 €", 1299.9], ["1.2만원", 12000], ["3만 5천원", 35000], ["1억 2,000만원", 120000000]])("%s keeps %d", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price }] }, unverified: [] });
  });

  test.each([["$1,299", 299], ["$999", 99], ["$129.99", 12999], ["1.2만원", 120000]])("%s does not keep %d", (shown, price) => {
    expect(read(shown, price)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
  });

  test("rejects non-finite numbers even against overflowing digit runs", () => {
    const huge = "9".repeat(310);
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(read(huge, value)).toEqual({ json: { items: [{ name: "Laptop", price: null }] }, unverified: ["items[0].price"] });
    }
  });
});
