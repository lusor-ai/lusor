import { describe, expect, test } from "bun:test";
import type { NodeFlags, StructuredNode } from "@lusor/format";
import { ANDROID_TREE, androidWalkFull } from "../src/crawl-android-walk.js";
import { walkIosList, type IosWalkIo } from "../src/crawl-walk.js";

const BASE_FLAGS: NodeFlags = {
  clickable: false,
  focusable: false,
  checkable: false,
  scrollable: false,
  long_clickable: false,
  focused: false,
  enabled: true,
};

function makeListScreen(labels: readonly string[]): string {
  const rowH = 100;
  const top = 120;
  const nodes: StructuredNode[] = [
    {
      stable_id: "root",
      class_name: "android.widget.FrameLayout",
      resource_id: "com.example.app:id/root",
      text: null,
      content_desc: null,
      bounds: { left: 0, top: 0, right: 400, bottom: 900 },
      depth: 0,
      visibility_pct: 100,
      flags: BASE_FLAGS,
    },
    {
      stable_id: "toolbar",
      class_name: "androidx.appcompat.widget.Toolbar",
      resource_id: "com.example.app:id/toolbar",
      text: null,
      content_desc: null,
      bounds: { left: 0, top: 0, right: 400, bottom: 100 },
      depth: 1,
      visibility_pct: 100,
      flags: BASE_FLAGS,
    },
    {
      stable_id: "title",
      class_name: "android.widget.TextView",
      resource_id: "com.example.app:id/title",
      text: "Orders",
      content_desc: null,
      bounds: { left: 16, top: 20, right: 200, bottom: 80 },
      depth: 2,
      visibility_pct: 100,
      flags: BASE_FLAGS,
    },
    {
      stable_id: "list",
      class_name: "androidx.recyclerview.widget.RecyclerView",
      resource_id: "com.example.app:id/orders_list",
      text: null,
      content_desc: null,
      bounds: { left: 0, top, right: 400, bottom: 880 },
      depth: 1,
      visibility_pct: 100,
      flags: { ...BASE_FLAGS, scrollable: true },
      can_scroll_backward: false,
      can_scroll_forward: false,
      scroll_axis: "vertical",
    },
  ];

  labels.forEach((label, i) => {
    const rowTop = top + i * rowH;
    nodes.push(
      {
        stable_id: `row_${i}`,
        class_name: "android.widget.LinearLayout",
        resource_id: "com.example.app:id/row",
        text: null,
        content_desc: null,
        bounds: { left: 0, top: rowTop, right: 400, bottom: rowTop + rowH },
        depth: 2,
        visibility_pct: 100,
        flags: { ...BASE_FLAGS, clickable: true },
        row: { index: i, count: labels.length, list: "list" },
      },
      {
        stable_id: `row_${i}_text`,
        class_name: "android.widget.TextView",
        resource_id: "com.example.app:id/row_title",
        text: label,
        content_desc: null,
        bounds: { left: 16, top: rowTop + 20, right: 380, bottom: rowTop + 80 },
        depth: 3,
        visibility_pct: 100,
        flags: BASE_FLAGS,
      },
    );
  });

  return androidWalkFull(nodes, 1);
}

describe("walkIosList pagination with persistent Load more row", () => {
  test("stops without tapping when two explicit pagination rows are visible", async () => {
    const full = makeListScreen(["Item 1", "Load more", "Load more"]);
    let taps = 0;
    const io: IosWalkIo = {
      size: () => ({ width: 400, height: 900 }),
      platform: ANDROID_TREE,
      treeOnly: true,
      read: async () => ({ tree: full, full, app: "com.example.app" }),
      shot: async () => ({ error: "treeOnly" }),
      send: async (verb) => {
        if (verb === "tap") taps++;
        return { ok: true, body: {} };
      },
      sleep: async () => false,
      checker: async () => { throw new Error("unexpected checker"); },
      halt: () => null,
      texts: () => [],
      topTap: () => null,
      progress: () => {},
    };
    const result = await walkIosList(io, { levels: 1, maxLast: Infinity, pagination: true, childCap: 0 });
    expect(taps).toBe(0);
    if ("error" in result) throw new Error(result.error);
    expect(result.endProven).toBe(false);
    expect(result.stopped?.reason).toContain("multiple load-more rows");
  });

  test("maps rows inserted above a persistent Load more row without skipping them or duplicating the button", async () => {
    const pages = [
      ["Item 1", "Item 2", "Load more"],
      ["Item 1", "Item 2", "Item 3", "Item 4", "Load more"],
      ["Item 1", "Item 2", "Item 3", "Item 4", "Item 5"],
    ];
    let pageIdx = 0;
    let tapCount = 0;

    const io: IosWalkIo = {
      size: () => ({ width: 400, height: 900 }),
      platform: ANDROID_TREE,
      treeOnly: true,
      read: async () => {
        const full = makeListScreen(pages[pageIdx]!);
        return { tree: full, full, app: "com.example.app" };
      },
      shot: async () => ({ error: "treeOnly" }),
      send: async (verb) => {
        if (verb === "tap") {
          tapCount += 1;
          pageIdx = Math.min(pageIdx + 1, pages.length - 1);
        }
        return { ok: true, body: {} };
      },
      sleep: async () => false,
      checker: async () => {
        throw new Error("checker should not be called in treeOnly mode");
      },
      halt: () => null,
      texts: () => [],
      topTap: () => null,
      progress: () => {},
    };

    const result = await walkIosList(io, {
      levels: 1,
      maxLast: Infinity,
      pagination: true,
      childCap: 0,
    });

    if ("error" in result) throw new Error(result.error);
    expect(tapCount).toBe(2);
    expect(result.endProven).toBe(true);
    expect(result.items.map((item) => item.text)).toEqual([
      "Item 1",
      "Item 2",
      "Item 3",
      "Item 4",
      "Item 5",
    ]);
  });

  test("does not skip newly loaded rows when a persistent Load more row stays visible on a single expansion", async () => {
    const pages = [
      ["Item 1", "Item 2", "Load more"],
      ["Item 1", "Item 2", "Item 3", "Item 4", "Load more"],
    ];
    let pageIdx = 0;
    let tapCount = 0;

    const io: IosWalkIo = {
      size: () => ({ width: 400, height: 900 }),
      platform: ANDROID_TREE,
      treeOnly: true,
      read: async () => {
        const full = makeListScreen(pages[pageIdx]!);
        return { tree: full, full, app: "com.example.app" };
      },
      shot: async () => ({ error: "treeOnly" }),
      send: async (verb) => {
        if (verb === "tap") {
          tapCount += 1;
          pageIdx = Math.min(pageIdx + 1, pages.length - 1);
        }
        return { ok: true, body: {} };
      },
      sleep: async () => false,
      checker: async () => {
        throw new Error("checker should not be called in treeOnly mode");
      },
      halt: () => null,
      texts: () => [],
      topTap: () => null,
      progress: () => {},
    };

    const result = await walkIosList(io, {
      levels: 1,
      maxLast: Infinity,
      pagination: true,
      childCap: 0,
    });

    // Second tap returns the same rows (no more items), so the walk stops there with Item 3 & Item 4 already mapped.
    if ("error" in result) throw new Error(result.error);
    expect(tapCount).toBe(2);
    expect(result.stopped?.reason).toContain("showed no more rows");
    expect(result.notes.some((note) => note.includes("showed between rows already seen"))).toBe(false);
    expect(result.items.map((item) => item.text)).toEqual([
      "Item 1",
      "Item 2",
      "Item 3",
      "Item 4",
      "Load more",
    ]);
  });
});
