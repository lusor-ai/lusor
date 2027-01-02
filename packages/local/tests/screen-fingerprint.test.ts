import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AppMapRecorder,
  appMapKey,
  resolveMapRoute,
  sanitizeScreenTitle,
  stableChromeFingerprint,
  type FingerprintInput,
} from "../src/app-map.js";
import { androidTitleOf, ElementIds, headingOf } from "../src/element-ids.js";

interface GoldenVector {
  name: string;
  description: string;
  input: FingerprintInput;
  expected: {
    title: string;
    layout: string;
    screenId: string;
  };
}

interface GoldenVectorFile {
  schemaVersion: number;
  algorithm: string;
  vectors: GoldenVector[];
  invarianceGroups: Array<{ name: string; vectors: string[] }>;
  distinctGroups: Array<{ name: string; vectors: string[] }>;
}

const LOCAL_VECTORS_PATH = join(import.meta.dir, "fixtures", "fingerprint-vectors.json");
const SHARED_VECTORS_PATH = join(import.meta.dir, "..", "..", "phone-cli", "app_maps", "fingerprint-vectors.json");

const localRaw = readFileSync(LOCAL_VECTORS_PATH, "utf8");
const suite = JSON.parse(localRaw) as GoldenVectorFile;
const byName = new Map(suite.vectors.map((v) => [v.name, v]));

describe("stableChromeFingerprint golden vectors", () => {
  test("shared phone-cli golden vector file stays byte-for-byte identical when present", () => {
    expect(suite.schemaVersion).toBe(1);
    expect(suite.algorithm).toBe("chrome:v1");
    expect(suite.vectors.length).toBeGreaterThanOrEqual(10);
    if (existsSync(SHARED_VECTORS_PATH)) {
      const sharedRaw = readFileSync(SHARED_VECTORS_PATH, "utf8");
      expect(sharedRaw).toBe(localRaw);
    }
  });

  for (const vector of suite.vectors) {
    test(`matches golden vector: ${vector.name}`, () => {
      const actual = stableChromeFingerprint(vector.input);
      expect(actual).toEqual({
        title: vector.expected.title,
        layout: vector.expected.layout,
        key: vector.expected.screenId,
      });
      expect(actual.key).toBe(appMapKey(vector.input.app, actual.title, actual.layout));
      expect(actual.layout.startsWith("chrome:v1|")).toBe(true);
      expect(actual.layout.length).toBeLessThanOrEqual(240);
    });
  }

  for (const group of suite.invarianceGroups) {
    test(`invariance group: ${group.name}`, () => {
      const results = group.vectors.map((name) => {
        const vec = byName.get(name);
        expect(vec).toBeDefined();
        return stableChromeFingerprint(vec!.input);
      });
      for (let i = 1; i < results.length; i++) {
        expect(results[i]).toEqual(results[0]);
      }
    });
  }

  for (const group of suite.distinctGroups) {
    test(`distinct group: ${group.name}`, () => {
      const keys = group.vectors.map((name) => {
        const vec = byName.get(name);
        expect(vec).toBeDefined();
        return stableChromeFingerprint(vec!.input).key;
      });
      expect(new Set(keys).size).toBe(keys.length);
    });
  }
});

describe("stableChromeFingerprint edge cases", () => {
  test("caps layout length cleanly at 240 chars on token boundaries", () => {
    const elements = Array.from({ length: 16 }, (_, i) => ({
      cls: "android.widget.Button",
      text: `ActionLabelNumber${String(i).padStart(2, "0")}`,
      frame: [48, 450 + i * 70, 900, 60] as const,
      interactive: true,
    }));
    const footer = Array.from({ length: 8 }, (_, i) => ({
      cls: "android.widget.FrameLayout",
      desc: `NavigationTabItem${String(i).padStart(2, "0")}`,
      frame: [i * 130, 2200, 120, 180] as const,
      interactive: true,
    }));
    const header = Array.from({ length: 6 }, (_, i) => ({
      cls: "android.widget.ImageButton",
      id: `com.example.big:id/custom_header_action_${String(i).padStart(2, "0")}`,
      frame: [i * 160, 100, 140, 140] as const,
      interactive: true,
    }));
    const fp = stableChromeFingerprint({
      app: "com.example.big",
      size: { width: 1080, height: 2400 },
      elements: [...header, ...elements, ...footer],
    });
    expect(fp.layout.length).toBeLessThanOrEqual(240);
    expect(fp.layout.endsWith(",")).toBe(false);
    expect(fp.layout.endsWith("|")).toBe(false);
    expect(fp.layout.endsWith("=")).toBe(false);
  });

  test("scrubs JWT, bearer, and high-entropy tokens from titles and buttons", () => {
    expect(sanitizeScreenTitle("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123")).toBe("");
    expect(sanitizeScreenTitle("Bearer token_value_here")).toBe("");
    expect(sanitizeScreenTitle("a1b2c3d4e5f6g7h8i9j0")).toBe("");
    expect(sanitizeScreenTitle("9:41 AM")).toBe("");
    expect(sanitizeScreenTitle("100%")).toBe("");
    expect(sanitizeScreenTitle("Wi-Fi")).toBe("");
    expect(sanitizeScreenTitle("Navigate up")).toBe("");
    expect(sanitizeScreenTitle("Create account")).toBe("Create account");
  });
});

describe("AppMapRecorder, resolveMapRoute, and element-ids integration", () => {
  test("ElementIds.read, headingOf, androidTitleOf, and AppMapRecorder match golden vector byte-for-byte", () => {
    const createAccountTree = [
      '<FrameLayout />  [0,0][1080,2400]',
      '  <View id="statusBarBackground" />  [0,0][1080,72]',
      '  [0]<ImageButton id="back_button" /> "Navigate up"  [0,96][144,240]',
      '  <TextView id="title" /> "Create account"  [168,124][788,208]',
      '  [1]<EditText id="email_field" /> "Email"  [64,520][1016,652]',
      '  [2]<Button id="next_btn" /> "Next"  [64,720][1016,852]',
    ].join("\n");

    const ids = new ElementIds();
    ids.read(createAccountTree, { pkg: "com.example.music", size: { width: 1080, height: 2400 } });
    const layout = ids.lastLayout();
    const title = headingOf(createAccountTree);

    expect(title).toBe("Create account");
    expect(androidTitleOf(createAccountTree)).toBe("Create account");
    expect(layout).toBe("chrome:v1|h=back|a=btn:next,input");

    const recorder = new AppMapRecorder("sess-1", "android");
    recorder.noteScreen(
      { app: "com.example.music", platform: "android", heading: title, layout: layout! },
      createAccountTree,
      (t) => t,
    );
    const payload = recorder.payload();
    expect(payload).not.toBeNull();
    expect(payload!.screens).toHaveLength(1);
    const expected = byName.get("android_custom_header_create_account")!.expected;
    expect(payload!.screens[0]!.title).toBe(expected.title);
    expect(payload!.screens[0]!.layout).toBe(expected.layout);
    expect(payload!.screens[0]!.key).toBe(expected.screenId);
  });

  test("untitled screens keep empty title and stay distinct in AppMapRecorder and resolveMapRoute", () => {
    const onboarding = byName.get("android_untitled_onboarding_step")!;
    const permissions = byName.get("android_untitled_permissions_step")!;
    const fpA = stableChromeFingerprint(onboarding.input);
    const fpB = stableChromeFingerprint(permissions.input);

    expect(fpA.title).toBe("");
    expect(fpB.title).toBe("");
    expect(fpA.key).not.toBe(fpB.key);

    const recorder = new AppMapRecorder("sess-2", "android");
    const rawA = { app: onboarding.input.app, platform: "android" as const, heading: fpA.title, layout: fpA.layout };
    const rawB = { app: permissions.input.app, platform: "android" as const, heading: fpB.title, layout: fpB.layout };
    const rawC = { app: onboarding.input.app, platform: "android" as const, heading: "Ready", layout: "chrome:v1|a=btn:done" };

    recorder.noteScreen(rawA, "", (t) => t);
    recorder.noteScreen(rawB, "", (t) => t);
    recorder.noteScreen(rawC, "", (t) => t);
    recorder.noteAction(rawA, { verb: "tap", kind: "label", value: "Get started" }, rawB);
    recorder.noteAction(rawB, { verb: "tap", kind: "label", value: "Allow" }, rawC);

    const payload = recorder.payload()!;
    expect(payload.screens).toHaveLength(3);
    expect(payload.screens[0]!.title).toBe("");
    expect(payload.screens[1]!.title).toBe("");

    const route = resolveMapRoute(recorder.snapshot(), {
      app: onboarding.input.app,
      target: "Allow",
    });
    expect(route).toEqual(["Get started", "Allow"]);
  });

  test("does not swallow app bar chrome inside a root CoordinatorLayout reporting ScrollView", () => {
    const home = stableChromeFingerprint({
      app: "io.material.catalog",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "android.widget.ScrollView", id: "io.material.catalog:id/cat_toc_coordinator_layout", frame: [0, 0, 1080, 2187], scrollable: true },
        { cls: "android.view.ViewGroup", id: "io.material.catalog:id/toolbar", frame: [0, 78, 1080, 180] },
        { cls: "android.widget.TextView", id: "io.material.catalog:id/header_logo", text: "Material 3", frame: [329, 168, 422, 135] },
        { cls: "android.widget.ImageButton", id: "io.material.catalog:id/cat_toc_search_button", desc: "Open the search bar", frame: [810, 168, 135, 135], interactive: true },
        { cls: "android.widget.ImageButton", id: "io.material.catalog:id/cat_toc_preferences_button", desc: "Open preferences dialog", frame: [945, 168, 135, 135], interactive: true },
        { cls: "androidx.recyclerview.widget.RecyclerView", frame: [0, 393, 1080, 1794], scrollable: true },
        { cls: "android.widget.TextView", text: "Buttons", frame: [48, 520, 220, 60] },
      ],
    });
    expect(home.title).toBe("Material 3");
    expect(home.layout).toBe("chrome:v1|h=cat_toc_preferences_button,search");

    const demo = stableChromeFingerprint({
      app: "io.material.catalog",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "android.widget.ScrollView", id: "io.material.catalog:id/cat_demo_fragment_container", frame: [0, 0, 1080, 2187], scrollable: false },
        { cls: "android.view.ViewGroup", id: "io.material.catalog:id/toolbar", frame: [0, 78, 1069, 180] },
        { cls: "android.widget.ImageButton", desc: "Close demo", frame: [0, 89, 158, 158], interactive: true },
        { cls: "android.widget.TextView", text: "Text Field", frame: [169, 126, 266, 83] },
        { cls: "android.widget.Button", id: "io.material.catalog:id/preferences", desc: "Preferences", frame: [933, 100, 136, 135], interactive: true },
        { cls: "android.widget.ScrollView", frame: [0, 258, 1080, 1929], scrollable: true },
        { cls: "android.widget.EditText", text: "Label, Filled text field", frame: [195, 314, 689, 157], interactive: true },
      ],
    });
    expect(demo.title).toBe("Text Field");
    expect(demo.layout).toBe("chrome:v1|h=preferences");
    expect(demo.key).not.toBe(home.key);
  });

  test("ignores action_bar_root wrappers when detecting toolbar chrome", () => {
    const fp = stableChromeFingerprint({
      app: "com.example.app",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "android.widget.FrameLayout", id: "com.example.app:id/action_bar_root", frame: [0, 0, 1080, 2400] },
        { cls: "android.widget.ScrollView", frame: [0, 200, 1080, 2000], scrollable: true },
        { cls: "android.widget.TextView", text: "Scrollable item", frame: [48, 300, 400, 60] },
      ],
    });
    expect(fp.title).toBe("");
    expect(fp.layout).toBe("chrome:v1|empty");
  });

  test("keeps direct scrollable body rows masked inside a single root ScrollView with a top toolbar", () => {
    const fp = stableChromeFingerprint({
      app: "com.example.app",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "android.widget.ScrollView", frame: [0, 0, 1080, 2400], scrollable: true },
        { cls: "android.view.ViewGroup", id: "com.example.app:id/toolbar", frame: [0, 78, 1080, 180] },
        { cls: "android.widget.TextView", text: "Profile", frame: [160, 130, 240, 72] },
        { cls: "android.widget.ImageButton", desc: "Back", frame: [0, 96, 120, 120], interactive: true },
        { cls: "android.widget.TextView", text: "Scrollable Heading", frame: [48, 320, 500, 60] },
        { cls: "android.widget.Button", text: "Buy now", frame: [48, 900, 400, 120], interactive: true },
      ],
    });
    expect(fp.title).toBe("Profile");
    expect(fp.layout).toBe("chrome:v1|h=back");
  });

  test("keeps an inline id/toolbar card masked inside a non-root scrollable list", () => {
    const fp = stableChromeFingerprint({
      app: "com.example.app",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "androidx.recyclerview.widget.RecyclerView", frame: [0, 260, 1080, 2000], scrollable: true },
        { cls: "android.view.ViewGroup", id: "com.example.app:id/toolbar", frame: [24, 300, 1032, 160] },
        { cls: "android.widget.TextView", text: "Inline Card Title", frame: [48, 340, 420, 64] },
        { cls: "android.widget.Button", text: "Inline Action", frame: [48, 960, 360, 100], interactive: true },
      ],
    });
    expect(fp.title).toBe("");
    expect(fp.layout).toBe("chrome:v1|empty");
  });

  test("keeps interactive SearchView and EditText with id/app_bar in header tokens", () => {
    const searchFp = stableChromeFingerprint({
      app: "com.example.app",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "androidx.appcompat.widget.SearchView", id: "com.example.app:id/app_bar", desc: "Search", frame: [48, 120, 984, 120], interactive: true },
      ],
    });
    expect(searchFp.layout).toBe("chrome:v1|h=search");

    const editFp = stableChromeFingerprint({
      app: "com.example.app",
      size: { width: 1080, height: 2400 },
      elements: [
        { cls: "android.widget.EditText", id: "com.example.app:id/search_toolbar", text: "Query", frame: [48, 120, 984, 120], interactive: true },
      ],
    });
    expect(editFp.layout).toBe("chrome:v1|h=search");
  });
});
