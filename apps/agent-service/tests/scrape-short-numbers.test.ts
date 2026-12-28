import { describe, expect, test } from "bun:test";
import { pageMarkdown, type ScrapeElement } from "../src/scrape.js";

const row = (...cells: Array<[label: string, x: number, width: number]>): ScrapeElement[] =>
  cells.map(([label, x, width]) => ({ label, desc: "", value: "", type: "text", frame: [x, 300, width, 36] }));
const read = (els: ScrapeElement[], platform: "android" | "ios" = "android") =>
  pageMarkdown("", [{ screen: { app: "app", title: "", els, size: { width: 720, height: 1280 } }, run: 0, pos: 0 }], platform, undefined);

describe("pageMarkdown short text at the start of a row", () => {
  test.each([
    ["a price", row(["$5", 32, 40], ["Coffee", 100, 120]), "- **$5 Coffee**"],
    ["a rating", row(["4.5", 32, 40], ["(1,204 reviews)", 90, 220]), "- **4.5 (1,204 reviews)**"],
    ["a chart position", row(["12", 32, 40], ["Song Title", 100, 200], ["3:45", 600, 60]), "- **12 Song Title**: 3:45"],
    ["a discount", row(["-20%", 32, 70], ["$79.99", 110, 110]), "- **-20% $79.99**"],
  ])("keeps %s", (_, els, line) => {
    expect(read(els)).toBe(line);
    expect(read(els, "ios")).toBe(line);
  });

  test.each([
    ["an icon font glyph", row(["\ue8b6", 32, 40], ["Settings", 100, 120], ["On", 620, 40]), "- **Settings**: On"],
    ["a bullet", row(["•", 32, 10], ["Wi-Fi", 60, 120], ["Home", 600, 80]), "- **Wi-Fi**: Home"],
  ])("still leaves out %s", (_, els, line) => {
    expect(read(els)).toBe(line);
  });
});
