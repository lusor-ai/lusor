import { describe, expect, test } from "bun:test";
import { parseUiautomatorXml } from "../src/drivers/uiautomator.js";
import { paintedUnder } from "../src/paint-order.js";

const size = { width: 1080, height: 2400 };
const full = "[0,0][1080,2400]";
const slot = "[848,152][975,278]";

function button(id: string, bounds = slot, order = 1): string {
  return `<node class="android.widget.Button" resource-id="app:id/${id}" content-desc="${id}" bounds="${bounds}" drawing-order="${order}" enabled="true" clickable="true"/>`;
}

function panel(order: number, content: string, bounds = full): string {
  return `<node class="android.widget.FrameLayout" bounds="${bounds}" drawing-order="${order}">`
    + `<node class="android.view.ViewGroup" bounds="[0,132][1080,300]">${content}</node></node>`;
}

function hidden(xml: string) {
  const nodes = parseUiautomatorXml(`<hierarchy><node bounds="${full}">${xml}</node></hierarchy>`, size);
  return [...paintedUnder(nodes, size)].map(k => nodes[k]!.resource_id);
}

describe("paintedUnder", () => {
  // A full-screen player draws over a queue. Blank areas between controls
  // mean the player does not meet the whole-layer coverage threshold.
  const player = panel(2, button("share"));
  const queue = panel(1, button("search", slot, 3) + button("other", "[0,152][127,278]"), "[0,0][1080,2001]");

  test("only hides the lower button occupying the same slot, regardless of traversal order", () => {
    expect(hidden(player + queue)).toEqual(["app:id/search"]);
    expect(hidden(queue + player)).toEqual(["app:id/search"]);
    expect(hidden(queue)).toEqual([]);
  });

  test("requires a known order between the panels, not between the buttons", () => {
    for (const order of [0, 1]) expect(hidden(panel(order, button("share")) + queue)).toEqual([]);
    expect(hidden(player.replace('drawing-order="2"', "") + queue)).toEqual([]);
    expect(hidden(panel(1, button("share")) + panel(2, button("search")))).toEqual(["app:id/share"]);
  });

  test("leaves ambiguous overlaps alone", () => {
    for (const upper of [
      panel(2, button("share", "[849,152][975,278]")),
      panel(2, button("share"), "[0,0][1080,400]"),
      player.replace('enabled="true"', 'enabled="false"'),
      player.replace('clickable="true"', 'clickable="false"'),
      player.replace('resource-id="app:id/share"', ""),
      player.replace('content-desc="share"', ""),
      player.replace("android.widget.Button", "android.widget.TextView"),
      player.replace("/>", `><node bounds="${slot}"/></node>`),
      panel(2, button("search")),
      panel(2, button("share") + button("edit")),
    ]) expect(hidden(upper + queue)).toEqual([]);
  });

  test("does not compare buttons within the same panel", () => {
    expect(hidden(panel(1, button("share") + button("search", slot, 2)))).toEqual([]);
  });

  test("keeps the existing layer threshold for ordinary content", () => {
    const layer = (height: number) => panel(2, `<node text="cover" bounds="[0,0][1080,${height}]"/>`);
    const lower = panel(1, button("search"));
    expect(hidden(layer(2040) + lower)).toEqual([]);
    expect(hidden(layer(2160) + lower)).toContain("app:id/search");
  });
});
