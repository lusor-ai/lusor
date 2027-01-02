import { describe, expect, test } from "bun:test";
import { resolveDeviceProfile } from "../src/device-profile.js";
import {
  createInteractEngine,
  type InteractDispatchRequest,
  type InteractElement,
  type InteractScreenInput,
  type InteractSize,
  type InteractTransport,
} from "../src/interact-engine.js";
import {
  iosFocusedEditableBottom,
  iosKeyboardGuard,
  iosKeyboardRect,
  swipeOffKeyboard,
  type KeyboardGuard,
} from "../src/keyboard-rect.js";

const IPHONE_16_PRO: InteractSize = { width: 402, height: 874 };
const IPHONE_SE: InteractSize = { width: 375, height: 667 };
const IPHONE_LANDSCAPE: InteractSize = { width: 874, height: 402 };

const ACTIONABLE_KEYS_TREE = [
  "Application, identifier: 'com.example.app', label: 'Form App'",
  "[1]   Button, {{26.3, 66.0}, {23.3, 36.0}}, identifier: 'discardBackButton', label: 'Back'",
  "[2]   Button, {{312.7, 66.0}, {69.3, 36.0}}, label: 'Save'",
  "[3]   StaticText, {{8.0, 278.7}, {386.0, 43.0}}, label: 'Name'",
  "[4]   TextField, {{28.0, 336.7}, {346.0, 24.7}}, value: Alex",
  "[5]   TextField, {{28.0, 446.7}, {346.0, 24.7}}, value: Acme Co, Keyboard Focused",
  "[6]   TextField, {{28.0, 556.7}, {346.0, 24.7}}",
  "[7]   Key, {{3.0, 583.0}, {34.0, 42.0}}, label: 'q'",
  "[8]   Key, {{43.0, 583.0}, {34.0, 42.0}}, label: 'w'",
  "[9]   Key, {{83.0, 583.0}, {34.0, 42.0}}, label: 'e'",
  "[10]  Key, {{290.0, 745.0}, {108.0, 42.0}}, label: 'return'",
].join("\n");

describe("iosKeyboardRect and iosKeyboardGuard", () => {
  test("extracts exact Keyboard container rect and focused editable bottom from full tree", () => {
    const fullTree = [
      "Application, identifier: 'com.example.app', label: 'App'",
      "  NavigationBar, {{0.0, 62.0}, {402.0, 44.0}}",
      "  TextField, {{28.0, 440.0}, {346.0, 30.0}}, value: Hello, Keyboard Focused",
      "  Keyboard, {{0.0, 562.0}, {402.0, 312.0}}",
      "    Key, {{3.0, 583.0}, {34.0, 42.0}}, label: 'q'",
    ].join("\n");
    const rect = iosKeyboardRect(fullTree, IPHONE_16_PRO);
    expect(rect).toEqual({ left: 0, top: 562, right: 402, bottom: 874 });
    expect(iosFocusedEditableBottom(fullTree)).toBe(470);
    expect(iosKeyboardGuard(fullTree, IPHONE_16_PRO, true)).toEqual({
      rect: { left: 0, top: 562, right: 402, bottom: 874 },
      focusedBottom: 470,
    });
  });

  test("builds rect from Key cluster with suggestion bar and attached Toolbar while ignoring top chrome", () => {
    const withToolbar = [
      "[1]   Toolbar, {{0.0, 44.0}, {402.0, 44.0}}",
      "[2]   Toolbar, {{0.0, 514.0}, {402.0, 44.0}}",
      ACTIONABLE_KEYS_TREE,
    ].join("\n");
    expect(iosKeyboardRect(withToolbar, IPHONE_16_PRO)).toEqual({
      left: 0,
      top: 514,
      right: 402,
      bottom: 874,
    });
    expect(iosKeyboardRect(ACTIONABLE_KEYS_TREE, IPHONE_16_PRO)).toEqual({
      left: 0,
      top: 535,
      right: 402,
      bottom: 874,
    });
  });

  test("handles Face ID landscape keyboards and iPhone SE heights without rejecting valid keys", () => {
    const landscapeTree = [
      "[1]   Key, {{10.0, 210.0}, {60.0, 38.0}}, label: 'q'",
      "[2]   Key, {{80.0, 210.0}, {60.0, 38.0}}, label: 'w'",
      "[3]   Key, {{150.0, 210.0}, {60.0, 38.0}}, label: 'e'",
      "[4]   Key, {{700.0, 300.0}, {120.0, 38.0}}, label: 'return'",
    ].join("\n");
    expect(iosKeyboardRect(landscapeTree, IPHONE_LANDSCAPE)).toEqual({
      left: 0,
      top: 162,
      right: 874,
      bottom: 402,
    });

    const seTree = [
      "[1]   TextView, {{16.0, 260.0}, {343.0, 44.0}}, value: Notes, Keyboard Focused",
      "[2]   Key, {{2.0, 415.0}, {34.0, 42.0}}, label: 'a'",
      "[3]   Key, {{40.0, 415.0}, {34.0, 42.0}}, label: 's'",
      "[4]   Key, {{78.0, 415.0}, {34.0, 42.0}}, label: 'd'",
      "[5]   Key, {{270.0, 610.0}, {100.0, 42.0}}, label: 'return'",
    ].join("\n");
    expect(iosKeyboardGuard(seTree, IPHONE_SE, true)).toEqual({
      rect: { left: 0, top: 367, right: 375, bottom: 667 },
      focusedBottom: 304,
    });
  });

  test("falls back to inferred band only when keyboardVisible is true and ignores 1-3 stray keys", () => {
    const threeKeys = [
      "[1]   Key, {{3.0, 583.0}, {34.0, 42.0}}, label: 'q'",
      "[2]   Key, {{43.0, 583.0}, {34.0, 42.0}}, label: 'w'",
      "[3]   Key, {{83.0, 583.0}, {34.0, 42.0}}, label: 'e'",
    ].join("\n");
    expect(iosKeyboardRect(threeKeys, IPHONE_16_PRO)).toBeUndefined();
    expect(iosKeyboardGuard(threeKeys, IPHONE_16_PRO, false)).toBeUndefined();
    expect(iosKeyboardGuard(threeKeys, IPHONE_16_PRO, null)).toBeUndefined();
    expect(iosKeyboardGuard(threeKeys, IPHONE_16_PRO, true)).toEqual({
      rect: { left: 0, top: Math.round(874 * 0.52), right: 402, bottom: 874 },
      focusedBottom: undefined,
    });
  });
});

describe("swipeOffKeyboard on iPhone geometry", () => {
  test("shifts caught flick startY above iOS keyboard and preserves catch params", () => {
    const guard: KeyboardGuard = { rect: { left: 0, top: 540, right: 402, bottom: 874 }, focusedBottom: 471 };
    const swipe = {
      startX: 201,
      startY: 741,
      endX: 201,
      endY: 511,
      durationMs: 170,
      catch_after_ms: 100,
      catch_hold_ms: 150,
    };
    const adjusted = swipeOffKeyboard(swipe, IPHONE_16_PRO, guard);
    expect(adjusted.startY).toBe(524);
    expect(adjusted.endY).toBe(294);
    expect(adjusted.catch_after_ms).toBe(100);
    expect(adjusted.catch_hold_ms).toBe(150);
  });

  test("ignores focusedBottom near safeBottom so TOP_SHARE keeps the swipe off the keyboard", () => {
    const guard: KeyboardGuard = { rect: { left: 0, top: 540, right: 402, bottom: 874 }, focusedBottom: 495 };
    const swipe = { startX: 201, startY: 741, endX: 201, endY: 511, durationMs: 170 };
    const adjusted = swipeOffKeyboard(swipe, IPHONE_16_PRO, guard);
    expect(adjusted.startY).toBeLessThanOrEqual(524);
    expect(adjusted.endY).toBeLessThan(adjusted.startY);
  });

  // Floating / split keyboards are narrower than the screen. A swipe that starts beside them but ends on a key must
  // still be moved above the keyboard, matching the start-on-keyboard path.
  const FLOATING_KEYBOARD: KeyboardGuard = {
    rect: { left: 96, top: 540, right: 306, bottom: 780 },
    focusedBottom: 471,
  };

  test("adjusts a swipe that starts beside a partial-width keyboard and ends on it", () => {
    const swipe = { startX: 40, startY: 700, endX: 200, endY: 620, durationMs: 170 };
    const adjusted = swipeOffKeyboard(swipe, IPHONE_16_PRO, FLOATING_KEYBOARD);
    expect(adjusted).not.toEqual(swipe);
    expect(adjusted.startY).toBeLessThanOrEqual(FLOATING_KEYBOARD.rect.top - 16);
    expect(adjusted.endY).toBeLessThan(adjusted.startY);
  });

  test("adjusts a swipe that starts on a partial-width keyboard the same way as a full-width start", () => {
    const onKeyboard = { startX: 200, startY: 700, endX: 200, endY: 500, durationMs: 170 };
    const adjusted = swipeOffKeyboard(onKeyboard, IPHONE_16_PRO, FLOATING_KEYBOARD);
    expect(adjusted.startY).toBe(524);
    expect(adjusted.endY).toBe(324);
  });

  test("adjusts a swipe whose path crosses a partial-width keyboard even when both ends are outside", () => {
    const crossing = { startX: 40, startY: 700, endX: 360, endY: 620, durationMs: 170 };
    const adjusted = swipeOffKeyboard(crossing, IPHONE_16_PRO, FLOATING_KEYBOARD);
    expect(adjusted).not.toEqual(crossing);
    expect(adjusted.startY).toBeLessThanOrEqual(FLOATING_KEYBOARD.rect.top - 16);
  });

  test("leaves swipes that never touch a partial-width keyboard unchanged", () => {
    const beside = { startX: 40, startY: 700, endX: 40, endY: 500, durationMs: 170 };
    expect(swipeOffKeyboard(beside, IPHONE_16_PRO, FLOATING_KEYBOARD)).toEqual(beside);

    const above = { startX: 200, startY: 400, endX: 200, endY: 300, durationMs: 170 };
    expect(swipeOffKeyboard(above, IPHONE_16_PRO, FLOATING_KEYBOARD)).toEqual(above);
  });

  test("keeps full-width keyboard behavior for on-keyboard and above-keyboard swipes", () => {
    const full: KeyboardGuard = { rect: { left: 0, top: 540, right: 402, bottom: 874 }, focusedBottom: 471 };
    const onKeyboard = { startX: 201, startY: 741, endX: 201, endY: 511, durationMs: 170 };
    const adjusted = swipeOffKeyboard(onKeyboard, IPHONE_16_PRO, full);
    expect(adjusted.startY).toBe(524);
    expect(adjusted.endY).toBe(294);

    const clear = { startX: 201, startY: 400, endX: 201, endY: 300, durationMs: 170 };
    expect(swipeOffKeyboard(clear, IPHONE_16_PRO, full)).toEqual(clear);
  });
});

describe("InteractEngine iOS scroll keyboard guard", () => {
  function makeFormElements(): InteractElement[] {
    return [
      { index: 1, label: "Save", desc: "Save", ident: "", cls: "Button", frame: [312, 66, 70, 36] },
      { index: 2, label: "Name", desc: "Name", ident: "", cls: "StaticText", frame: [8, 278, 386, 43] },
      { index: 3, label: "Alex", desc: "", ident: "", cls: "TextField", value: "Alex", frame: [28, 336, 346, 25] },
      { index: 4, label: "Acme Co", desc: "", ident: "", cls: "TextField", value: "Acme Co", frame: [28, 446, 346, 25] },
      { index: 5, label: "q", desc: "q", ident: "", cls: "Key", frame: [3, 583, 34, 42] },
      { index: 6, label: "w", desc: "w", ident: "", cls: "Key", frame: [43, 583, 34, 42] },
      { index: 7, label: "e", desc: "e", ident: "", cls: "Key", frame: [83, 583, 34, 42] },
      { index: 8, label: "return", desc: "return", ident: "", cls: "Key", frame: [290, 745, 108, 42] },
    ];
  }

  function makeScreen(tree: string, els: readonly InteractElement[]): InteractScreenInput<InteractElement> {
    return { text: JSON.stringify({ elements: els }), tree, els, size: IPHONE_16_PRO, source: "tree", settled: true };
  }

  test("iOS scroll applies keyboardGuard and moves startY above the keyboard", async () => {
    const dispatched: InteractDispatchRequest[] = [];
    const transport: InteractTransport<InteractElement> = {
      platform: "ios",
      readMode: "tree",
      profile: resolveDeviceProfile({ platform: "ios", route: "ios_wda", readMode: "tree", swipeCatchSchema: 1 }),
      size: () => IPHONE_16_PRO,
      keyboardGuard: (screen) => iosKeyboardGuard(screen?.tree ?? "", screen?.size ?? IPHONE_16_PRO, true),
      dispatch: async (req) => {
        dispatched.push(req);
        return { ok: true };
      },
      readScreen: async () => makeScreen(ACTIONABLE_KEYS_TREE, makeFormElements()),
    };
    const engine = createInteractEngine(transport);
    engine.adoptRead(makeScreen(ACTIONABLE_KEYS_TREE, makeFormElements()), { settled: true });

    const res = await engine.scroll({ direction: "down", raw: true, capture: false });
    expect(res.ok).toBe(true);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]?.verb).toBe("swipe");
    expect(Number(dispatched[0]?.params.startY)).toBeLessThanOrEqual(519);
    expect(Number(dispatched[0]?.params.endY)).toBeLessThan(Number(dispatched[0]?.params.startY));
  });
});
