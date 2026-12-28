import { describe, expect, test } from "bun:test";
import { ReadEvidence, numbersRead, unreadCells } from "../src/row-grounding.js";

function read(screen: string): ReadEvidence {
  const ev = new ReadEvidence();
  ev.note(screen);
  return ev;
}

describe("numbers grouped the Indian way", () => {
  test.each([
    ["₹1,29,999", "129999"],
    ["₹12,50,000", "1250000"],
    ["₹1,25,00,000", "12500000"],
    ["₹1,29,999.50", "129999.50"],
  ])("%s on the screen supports %s", (shown, answer) => {
    expect(numbersRead(answer, read(`Price ${shown}`))).toBe(true);
    expect(numbersRead(shown, read(`Price ${shown}`))).toBe(true);
  });

  test("a value with a different leading digit was not read", () => {
    const ev = read("Price ₹1,29,999");
    expect(numbersRead("₹5,29,999", ev)).toBe(false);
    expect(unreadCells([{ row: "Laptop", price: "₹5,29,999" }], ev)).toHaveLength(1);
    expect(unreadCells([{ row: "Laptop", price: "₹1,29,999" }], ev)).toEqual([]);
  });

  test("groups of three still read as one number", () => {
    const ev = read("Price $1,129,999.50");
    expect(numbersRead("1129999.50", ev)).toBe(true);
    expect(numbersRead("$5,129,999.50", ev)).toBe(false);
  });

  test("comma tuples do not partially match as Indian numbers while prose lists still match", () => {
    expect(numbersRead("1020300", read("[10,20,300,400]"))).toBe(false);
    expect(numbersRead("1234567", read("12,34,567,890"))).toBe(false);

    const prose = read("Prices: ₹1,29,999, ₹2,50,000");
    expect(numbersRead("129999", prose)).toBe(true);
    expect(numbersRead("₹1,29,999", prose)).toBe(true);
    expect(numbersRead("250000", prose)).toBe(true);
    expect(numbersRead("₹2,50,000", prose)).toBe(true);
  });
});
