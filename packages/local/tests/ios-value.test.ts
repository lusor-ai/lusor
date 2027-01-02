import { describe, expect, test } from "bun:test";
import { parseTree } from "../src/element-ids.js";
import { treeNodes } from "../src/ios-rows.js";

function values(line: string) {
  return [parseTree(line).nodes[0]?.val, treeNodes(line)[0]?.value];
}

describe("iOS tree values", () => {
  // Redacted capture from a synthetic UIKit text view on iOS 27.3 simulator.
  test("keeps a comma-containing value in both tree readers", () => {
    const line = "  TextView, {{16.0, 106.3}, {408.0, 150.0}}, identifier: 'fixture-editor', value: Friday, 1 January 2027, 12:30";
    expect(values(line)).toEqual(["Friday, 1 January 2027, 12:30", "Friday, 1 January 2027, 12:30"]);
  });

  test("separates the keyboard focus marker from the complete value", () => {
    const line = "  TextView, {{16.0, 106.3}, {408.0, 150.0}}, identifier: 'fixture-editor', value: Friday, 1 January 2027, 12:30, Keyboard Focused";
    expect(values(line)).toEqual(["Friday, 1 January 2027, 12:30", "Friday, 1 January 2027, 12:30"]);
  });

  test("preserves grouped amounts and localized decimal separators", () => {
    for (const amount of ["$1,250.75", "12,50 €", "1,29,999"]) {
      expect(values(`[7]  StaticText, {{1.0, 2.0}, {50.0, 20.0}}, value: ${amount}`)).toEqual([amount, amount]);
    }
  });

  test("strips known trailing state markers and keeps words inside values", () => {
    const prefix = "[4]   TextField, {{1.0, 2.0}, {50.0, 20.0}}, value: ";
    expect(values(prefix + "Selected, Enabled here, Selected, Disabled, Focused")).toEqual(["Selected, Enabled here", "Selected, Enabled here"]);
    expect(values(prefix + "A, B, Focused · e42")).toEqual(["A, B", "A, B"]);
    expect(values(prefix + "'A, B', Keyboard Focused")).toEqual(["A, B", "A, B"]);
    expect(values(prefix + "0, Disabled")).toEqual(["0", "0"]);
  });

  test("does not invent a value from a label or placeholder", () => {
    const line = "  StaticText, {{1.0, 2.0}, {50.0, 20.0}}, label: 'Example, value: not a value'";
    expect(values(line)).toEqual(["", null]);
    const field = "  TextField, {{1.0, 2.0}, {50.0, 20.0}}, placeholderValue: 'Example, value: hint', value: A, B";
    expect(values(field)).toEqual(["A, B", "A, B"]);
  });
});
