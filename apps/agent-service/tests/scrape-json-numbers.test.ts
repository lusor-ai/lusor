import { describe, expect, test } from "bun:test";
import { verifiedJson } from "../src/scrape.js";

const schema = {
  type: "object",
  properties: { items: { type: "array", items: { type: "object", properties: { name: { type: "string" }, price: { type: "number" } } } } },
};
const read = (shown: string, price: number) =>
  verifiedJson(schema, { "items[0].name": "Laptop", "items[0].price": price }, `# Shop\n- **Laptop**: ${shown}`);

describe("verifiedJson number fields", () => {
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
