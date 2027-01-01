import { describe, expect, test } from "bun:test";
import type { StructuredNode } from "@lusor/format";
import { ANDROID_TREE, androidUnit, androidWalkFull } from "../src/crawl-android-walk.js";

const FLAGS = {
  clickable: false,
  focusable: false,
  checkable: false,
  scrollable: false,
  long_clickable: false,
  focused: false,
  enabled: true,
};

function node(
  id: string,
  cls: string,
  depth: number,
  bounds: [number, number, number, number],
  over: Partial<StructuredNode> = {},
): StructuredNode {
  const [left, top, right, bottom] = bounds;
  return {
    stable_id: id,
    class_name: cls,
    resource_id: null,
    text: null,
    content_desc: null,
    bounds: { left, top, right, bottom },
    depth,
    visibility_pct: 100,
    flags: FLAGS,
    ...over,
  };
}

function wifiSettingsTree(opts: {
  scroll: boolean;
  available: string[];
  back?: boolean;
  fwd?: boolean;
  collectionItemInfo?: boolean;
  extraNodes?: StructuredNode[];
}): StructuredNode[] {
  const scrollWords = opts.scroll
    ? {
      can_scroll_backward: opts.back ?? false,
      can_scroll_forward: opts.fwd ?? true,
    }
    : {};
  const nodes: StructuredNode[] = [
    node("root", "android.widget.FrameLayout", 0, [0, 0, 1080, 2400]),
    ...(opts.extraNodes ?? []),
    node("scroll", "android.widget.ScrollView", 1, [0, 522, 1080, 2187], {
      resource_id: "com.android.settings:id/wifi_settings_nested_scroll_view",
      flags: { ...FLAGS, scrollable: opts.scroll },
      ...scrollWords,
    }),
    node("content", "android.widget.LinearLayout", 2, [0, 522, 1080, 2187], {
      resource_id: "com.android.settings:id/content",
    }),
    node("cat1", "android.widget.TextView", 3, [0, 522, 1080, 624], {
      resource_id: "com.android.settings:id/connected_network_category",
      text: "Current network",
      flags: { ...FLAGS, clickable: true },
    }),
    node("connected_list", "androidx.recyclerview.widget.RecyclerView", 3, [0, 624, 1080, 821], {
      resource_id: "com.android.settings:id/connected_list",
    }),
    node("conn_row", "android.widget.LinearLayout", 4, [0, 624, 1080, 821], {
      flags: { ...FLAGS, clickable: true },
      ...(opts.collectionItemInfo ? { row: { index: 0, count: 1, list: "connected_list" } } : {}),
    }),
    node("conn_title", "android.widget.TextView", 5, [180, 664, 700, 729], {
      resource_id: "android:id/title",
      text: "Home Wi-Fi",
    }),
    node("conn_summary", "android.widget.TextView", 5, [180, 729, 400, 780], {
      resource_id: "android:id/summary",
      text: "Connected",
    }),
    node("cat2", "android.widget.TextView", 3, [0, 821, 1080, 923], {
      resource_id: "com.android.settings:id/available_network_category",
      text: "Available networks",
      flags: { ...FLAGS, clickable: true },
    }),
  ];

  const rowH = 197;
  const twBottom = Math.min(923 + opts.available.length * rowH, 2187);
  nodes.push(
    node("twlist", "androidx.recyclerview.widget.RecyclerView", 3, [0, 923, 1080, twBottom], {
      resource_id: "com.android.settings:id/twlist",
    }),
  );
  opts.available.forEach((name, idx) => {
    const top = 923 + idx * rowH;
    const bottom = Math.min(top + rowH, 2187);
    nodes.push(
      node(`avail_${idx}`, "android.widget.LinearLayout", 4, [0, top, 1080, bottom], {
        flags: { ...FLAGS, clickable: true },
        ...(opts.collectionItemInfo
          ? { row: { index: idx, count: opts.available.length, list: "twlist" } }
          : {}),
      }),
      node(`avail_title_${idx}`, "android.widget.TextView", 5, [180, top + 40, 700, Math.min(top + 105, bottom)], {
        resource_id: "android:id/title",
        text: name,
      }),
    );
  });

  if (twBottom < 2187) {
    nodes.push(
      node("spacer", "android.view.View", 3, [0, twBottom, 1080, 2187], {
        resource_id: "com.android.settings:id/bottom_area",
      }),
    );
  }
  return nodes;
}

describe("crawl-android-walk sibling non-scrolling lists in a ScrollView", () => {
  test("keeps rows from both sibling RecyclerViews when the outer ScrollView does not scroll", () => {
    const k = androidUnit(1080, 2400);
    const full = androidWalkFull(wifiSettingsTree({ scroll: false, available: ["Add network"] }), k);
    const names = ANDROID_TREE.cells(full).map((c) => c.name);
    expect(names).toEqual(["Current network", "Home Wi-Fi", "Available networks", "Add network"]);
    expect(ANDROID_TREE.inPlace!(full)).toBe(true);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(522 / k, 0);
  });

  test("keeps rows from both sibling RecyclerViews when the outer ScrollView scrolls", () => {
    const k = androidUnit(1080, 2400);
    const full = androidWalkFull(
      wifiSettingsTree({ scroll: true, available: ["Net A", "Net B", "Net C", "Net D", "Add network"] }),
      k,
    );
    const names = ANDROID_TREE.cells(full).map((c) => c.name);
    expect(names).toEqual([
      "Current network",
      "Home Wi-Fi",
      "Available networks",
      "Net A",
      "Net B",
      "Net C",
      "Net D",
      "Add network",
    ]);
    expect(ANDROID_TREE.inPlace!(full)).toBe(false);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(522 / k, 0);
  });

  test("stays on scrolling multi-list ScrollView when child RecyclerView rows carry CollectionItemInfo", () => {
    const k = androidUnit(1080, 2400);
    const full = androidWalkFull(
      wifiSettingsTree({
        scroll: true,
        available: ["Net A", "Net B", "Net C", "Net D", "Add network"],
        collectionItemInfo: true,
      }),
      k,
    );
    const names = ANDROID_TREE.cells(full).map((c) => c.name);
    expect(names).toEqual([
      "Current network",
      "Home Wi-Fi",
      "Available networks",
      "Net A",
      "Net B",
      "Net C",
      "Net D",
      "Add network",
    ]);
    expect(ANDROID_TREE.inPlace!(full)).toBe(false);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(522 / k, 0);
    expect(ANDROID_TREE.canScrollForward!({ tree: full, full, app: "" }, 2400 / k)).toBe(true);
  });

  test("keeps all sibling rows when scrolling multi-list ScrollView reports back=false and fwd=false", () => {
    const k = androidUnit(1080, 2400);
    const full = androidWalkFull(
      wifiSettingsTree({
        scroll: true,
        back: false,
        fwd: false,
        available: ["Net A", "Add network"],
        collectionItemInfo: true,
      }),
      k,
    );
    const names = ANDROID_TREE.cells(full).map((c) => c.name);
    expect(names).toEqual(["Current network", "Home Wi-Fi", "Available networks", "Net A", "Add network"]);
    expect(ANDROID_TREE.inPlace!(full)).toBe(true);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(522 / k, 0);
    expect(ANDROID_TREE.canScrollForward!({ tree: full, full, app: "" }, 2400 / k)).toBe(false);
  });

  test("picks non-scrolling multi-list ScrollView alongside an unrelated small scrollable widget", () => {
    const k = androidUnit(1080, 2400);
    const extraNodes: StructuredNode[] = [
      node("ticker", "android.widget.ScrollView", 1, [0, 120, 1080, 260], {
        resource_id: "com.android.settings:id/status_ticker",
        flags: { ...FLAGS, scrollable: true },
        can_scroll_backward: false,
        can_scroll_forward: true,
      }),
      node("ticker_text", "android.widget.TextView", 2, [40, 140, 600, 220], {
        text: "Wi-Fi is on",
      }),
    ];
    const full = androidWalkFull(
      wifiSettingsTree({ scroll: false, available: ["Add network"], extraNodes }),
      k,
    );
    const names = ANDROID_TREE.cells(full).map((c) => c.name);
    expect(names).toEqual(["Current network", "Home Wi-Fi", "Available networks", "Add network"]);
    expect(ANDROID_TREE.inPlace!(full)).toBe(true);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(522 / k, 0);
  });

  test("alt fallback skips child RecyclerViews inside a scrolling multi-list ScrollView", () => {
    const k = androidUnit(1080, 2400);
    const extraNodes: StructuredNode[] = [
      node("pager", "android.view.ViewGroup", 1, [0, 120, 1080, 260], {
        resource_id: "com.android.settings:id/header_scroller",
        flags: { ...FLAGS, scrollable: true },
        can_scroll_backward: false,
        can_scroll_forward: true,
      }),
      node("tab_a", "android.widget.TextView", 2, [40, 140, 400, 220], { text: "Tab A" }),
      node("tab_b", "android.widget.TextView", 2, [440, 140, 800, 220], { text: "Tab B" }),
    ];
    const full = androidWalkFull(
      wifiSettingsTree({
        scroll: true,
        available: ["Net A", "Net B", "Add network"],
        collectionItemInfo: true,
        extraNodes,
      }),
      k,
    );
    expect(ANDROID_TREE.inPlace!(full)).toBe(false);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(120 / k, 0);
  });

  test("still prefers a single nested RecyclerView inside a ScrollView", () => {
    const k = androidUnit(1080, 2400);
    const single: StructuredNode[] = [
      node("root", "android.widget.FrameLayout", 0, [0, 0, 1080, 2400]),
      node("scroll", "android.widget.ScrollView", 1, [0, 300, 1080, 2100], {
        flags: { ...FLAGS, scrollable: true },
        can_scroll_backward: false,
        can_scroll_forward: true,
      }),
      node("wrap", "android.widget.LinearLayout", 2, [0, 300, 1080, 2100]),
      node("only_list", "androidx.recyclerview.widget.RecyclerView", 3, [0, 420, 1080, 2100], {
        resource_id: "com.example:id/only_list",
      }),
      node("row_0", "android.widget.LinearLayout", 4, [0, 420, 1080, 620], { flags: { ...FLAGS, clickable: true } }),
      node("t_0", "android.widget.TextView", 5, [100, 460, 600, 520], { text: "Only item" }),
    ];
    const full = androidWalkFull(single, k);
    expect(ANDROID_TREE.cells(full).map((c) => c.name)).toEqual(["Only item"]);
    expect(ANDROID_TREE.listFrame(full)?.[1]).toBeCloseTo(420 / k, 0);
    expect(ANDROID_TREE.canScrollForward!({ tree: full, full, app: "" }, 2400 / k)).toBe(true);
  });
});
