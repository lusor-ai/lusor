import { describe, expect, test } from "bun:test";
import { pageMarkdown, type ScrapeElement } from "../src/scrape.js";

const row = (...cells: Array<[label: string, x: number, width: number]>): ScrapeElement[] =>
  cells.map(([label, x, width]) => ({ label, desc: "", value: "", type: "text", frame: [x, 300, width, 36] }));
const read = (els: ScrapeElement[], platform: "android" | "ios" = "android") =>
  pageMarkdown("", [{ screen: { app: "app", title: "", els, size: { width: 720, height: 1280 } }, run: 0, pos: 0 }], platform, undefined);

describe("pageMarkdown short Korean, Chinese and Japanese labels", () => {
  test.each([
    ["a Korean label", row(["조회", 32, 60], ["1.2만", 110, 200]), "- **조회**\n- **1.2만**"],
    ["a one-character Korean label", row(["집", 32, 60], ["서울시 강남구", 110, 200]), "- **집**\n- **서울시 강남구**"],
    ["a one-character Chinese label", row(["价", 32, 30], ["128元", 80, 200]), "- **价**\n- **128元**"],
    ["a Chinese label", row(["价格", 32, 60], ["128元", 110, 200]), "- **价格**\n- **128元**"],
    ["a hiragana label", row(["あて", 32, 60], ["山田太郎", 110, 200]), "- **あて**\n- **山田太郎**"],
    ["a katakana label", row(["メモ", 32, 60], ["買い物リスト", 110, 200]), "- **メモ**\n- **買い物リスト**"],
  ])("keeps %s next to its value", (_, els, lines) => {
    expect(read(els)).toBe(lines);
    expect(read(els, "ios")).toBe(lines);
  });

  test("keeps every tab of a horizontal tab row", () => {
    const tabs = row(["마켓", 32, 70], ["해외", 120, 70], ["공모주", 210, 90], ["토론", 320, 70], ["지표", 410, 70], ["가상자산", 500, 120]);
    const lines = "- **마켓**\n- **해외**\n- **공모주**\n- **토론**\n- **지표**\n- **가상자산**";
    expect(read(tabs)).toBe(lines);
    expect(read(tabs, "ios")).toBe(lines);
  });

  test("keeps a right-aligned value on its label's line", () => {
    const els = row(["조회", 32, 60], ["1.2만", 500, 190]);
    expect(read(els)).toBe("- **조회**: 1.2만");
    expect(read(els, "ios")).toBe("- **조회**: 1.2만");
  });

  test.each([
    ["an icon font glyph", row(["\ue8b6", 32, 40], ["알림 설정", 100, 120], ["켬", 620, 40]), "- **알림 설정**: 켬"],
    ["a bullet", row(["•", 32, 10], ["와이파이", 60, 120]), "- **와이파이**"],
    ["a katakana middle dot", row(["・", 32, 10], ["買い物リスト", 60, 120]), "- **買い物リスト**"],
  ])("still leaves out %s", (_, els, line) => {
    expect(read(els)).toBe(line);
    expect(read(els, "ios")).toBe(line);
  });
});
