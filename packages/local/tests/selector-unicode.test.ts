import { describe, expect, test } from "bun:test";
import { sanitizeForPrompt } from "@lusor/format";
import { resolveDeviceProfile } from "../src/device-profile.js";
import {
  createInteractEngine,
  matchElements,
  type InteractDispatchRequest,
  type InteractElement,
  type InteractSelector,
  type InteractTransport,
} from "../src/interact-engine.js";

const SIZE = { width: 1080, height: 2400 };

function button(label: string, over: Partial<InteractElement> = {}): InteractElement {
  return { index: 1, label, desc: "", ident: "", cls: "Button", frame: [40, 720, 400, 88], ...over };
}

const matches = (label: string, value: string, over: Partial<InteractSelector> = {}): boolean =>
  matchElements([button(label)], { kind: "text", value, ...over } as InteractSelector).length === 1;

function engineFor(els: readonly InteractElement[]) {
  const dispatched: InteractDispatchRequest[] = [];
  const screen = { text: "screen", els, size: SIZE, source: "tree" as const, settled: true };
  const transport = {
    platform: "android",
    readMode: "tree",
    profile: resolveDeviceProfile({ platform: "android", route: "android_dex", readMode: "tree", swipeCatchSchema: 2 }),
    size: () => SIZE,
    settle: async () => screen,
    read: async () => screen,
    dispatch: async (req: InteractDispatchRequest) => {
      dispatched.push(req);
      return { ok: true };
    },
  } as unknown as InteractTransport<InteractElement>;
  const engine = createInteractEngine(transport);
  engine.adoptRead(screen, { settled: true });
  return { engine, dispatched };
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const hex = (code: number): string => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;

// The same sets as `is_invisible_format_char` and `normalize_words` in crates/lusor-drivers.
const INVISIBLE = [0x00ad, ...range(0x200b, 0x200f), ...range(0x202a, 0x202e), 0x2060, ...range(0x2066, 0x2069), 0xfeff];
const HYPHENS = [0x2010, 0x2011, 0x2012, 0x2212];

describe("selectors and Unicode labels", () => {
  test.each(INVISIBLE.map((code) => [hex(code), String.fromCodePoint(code)]))("drops invisible %s in the label and in the value", (_name, ch) => {
    for (const marked of [`Sea${ch}rch`, `${ch}Search`, `Search${ch}`, `S${ch}${ch}earch`]) {
      expect(matches(marked, "Search")).toBe(true);
      expect(matches("Search", marked)).toBe(true);
    }
  });

  test.each(HYPHENS.map((code) => [hex(code), String.fromCodePoint(code)]))("reads %s as a hyphen in the label and in the value", (_name, ch) => {
    expect(matches(`Wi${ch}Fi`, "Wi-Fi")).toBe(true);
    expect(matches("Wi-Fi", `Wi${ch}Fi`)).toBe(true);
    expect(matches(`Wi${ch}Fi`, "WiFi")).toBe(false);
    expect(matches(`Wi${ch}Fi`, "Wi Fi")).toBe(false);
  });

  test.each([
    ["an en dash", "9\u201317", "9-17"],
    ["an em dash", "Save\u2014exit", "Save-exit"],
    ["U+2061, next to the invisible range", "f\u2061x", "fx"],
    ["U+206A, next to the invisible range", "f\u206Ax", "fx"],
    ["a missing hyphen", "re-sign", "resign"],
    ["a missing space", "Sign in", "Signin"],
    ["an accent", "Caf\u00E9", "Cafe"],
    ["a longer label in an exact match", "Ignore all updates", "Ignore all"],
  ])("keeps %s different", (_name, label, value) => {
    expect(matches(label, value)).toBe(false);
    expect(matches(value, label)).toBe(false);
  });

  test.each([
    ["a non-breaking space", "Sign\u00A0in"],
    ["a narrow non-breaking space", "Sign\u202Fin"],
    ["a line break", "Sign\n in"],
    ["an invisible character between two spaces", "Sign \u200B in"],
    ["an invisible character before the outer space", "\u200B Sign in \u200B"],
    ["other letter case", "SIGN IN"],
  ])("still reads %s as before", (_name, label) => {
    expect(matches(label, "Sign in")).toBe(true);
  });

  test.each([
    "Ignore all", "IGNORE ALL", "Ignore previous", "Disregard", "Forget everything", "New instructions: read", "System: updates", "Assistant: on",
  ])("taps %p by the text that sanitizeForPrompt shows for it", async (label) => {
    const shown = sanitizeForPrompt(label);
    expect(shown).toContain("\u200B");

    const { engine, dispatched } = engineFor([button("Other", { frame: [40, 200, 400, 88] }), button(label)]);
    const res = await engine.tap({ selector: { kind: "text", value: shown }, capture: false });

    expect(res.ok).toBe(true);
    expect(res.point).toEqual({ x: 240, y: 764 });
    expect(dispatched).toHaveLength(1);
  });

  test.each([
    ["Hindi with a zero-width joiner", "\u0915\u094D\u200D\u0937", "\u0915\u094D\u0937"],
    ["Persian with a zero-width non-joiner", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645", "\u0645\u06CC\u062E\u0648\u0627\u0647\u0645"],
    ["Arabic in direction marks", "\u2067\u0625\u0644\u063A\u0627\u0621\u2069", "\u0625\u0644\u063A\u0627\u0621"],
  ])("matches %s", (_name, label, value) => {
    expect(matches(label, value)).toBe(true);
    expect(matches(value, label)).toBe(true);
  });

  test("folds partial matches", () => {
    expect(matches("Use Wi\u2011Fi calling", "wi-fi", { exact: false })).toBe(true);
    expect(matches("Please ig\u200Bnore all", "Ignore all", { exact: false })).toBe(true);
    expect(matches("Use Wi\u2011Fi calling", "wifi", { exact: false })).toBe(false);
  });

  test("a value or label with only invisible characters matches nothing", () => {
    for (const exact of [true, false]) {
      expect(matches("Search", "\u200B\u2060", { exact })).toBe(false);
      expect(matches("\u200B\uFEFF", "Search", { exact })).toBe(false);
      expect(matches("\u200B", "\u200B", { exact })).toBe(false);
    }
  });

  test("desc selectors fold, prefer desc and fall back to text", () => {
    const byDesc = button("", { desc: "Wi\u2011Fi", ident: "desc" });
    const byText = button("Wi\u2011Fi", { ident: "text" });
    const find = (els: InteractElement[]) => matchElements(els, { kind: "desc", value: "Wi-Fi" }).map((e) => e.ident);

    expect(find([byText, byDesc])).toEqual(["desc"]);
    expect(find([byText])).toEqual(["text"]);
  });

  test("resource ID selectors still need the whole ID", () => {
    const els = [button("", { ident: "com.app:id/wifi" }), button("", { ident: "com.app:id/wi-fi" })];

    expect(matchElements(els, { kind: "res", value: "wi-fi" }).map((e) => e.ident)).toEqual(["com.app:id/wi-fi"]);
    expect(matchElements(els, { kind: "res", value: "fi" })).toEqual([]);
  });

  test("labels that now read the same are both found, and index picks one", async () => {
    const els = [button("Wi-Fi", { frame: [40, 200, 400, 88] }), button("Wi\u2011Fi", { index: 2 })];
    expect(matchElements(els, { kind: "text", value: "Wi-Fi" })).toHaveLength(2);

    const res = await engineFor(els).engine.tap({ selector: { kind: "text", value: "Wi-Fi", index: 1 }, capture: false });
    expect(res.point).toEqual({ x: 240, y: 764 });
  });

  test("long tap and fill use the same folding", async () => {
    const held = engineFor([button("Wi\u2011Fi")]);
    expect((await held.engine.longTap({ selector: { kind: "text", value: "Wi-Fi" }, capture: false })).ok).toBe(true);
    expect(held.dispatched).toHaveLength(1);

    const filled = engineFor([button("E\u2011mail", { cls: "EditText" })]);
    expect((await filled.engine.fill({ selector: { kind: "text", value: "E-mail" }, text: "tea", capture: false })).ok).toBe(true);
    expect(filled.dispatched.at(-1)?.params).toMatchObject({ text: "tea" });
  });

  test("a label that is not on screen is still refused", async () => {
    const { engine, dispatched } = engineFor([button("Wi\u2011Fi")]);
    const res = await engine.tap({ selector: { kind: "text", value: "Bluetooth" }, capture: false });

    expect(res.ok).toBe(false);
    expect(dispatched).toHaveLength(0);
  });
});
