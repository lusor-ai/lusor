import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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

  describe("overflow buttons without a resource id", () => {
    const moreSlot = "[975,152][1080,278]";
    const more = (bounds = moreSlot, extra = "") =>
      `<node class="android.widget.ImageView" content-desc="More options" bounds="${bounds}" drawing-order="4" enabled="true" clickable="true"${extra}/>`;
    const hiddenLabels = (xml: string) => {
      const nodes = parseUiautomatorXml(xml.startsWith("<?xml") ? xml : `<hierarchy><node bounds="${full}">${xml}</node></hierarchy>`, size);
      return [...paintedUnder(nodes, size)].map(k => nodes[k]!.content_desc);
    };
    const page = panel(1, more());

    test("hides the lower twin and keeps the one on top", () => {
      expect(hiddenLabels(panel(2, more()) + page)).toEqual(["More options"]);
      expect(hiddenLabels(page + panel(2, more()))).toEqual(["More options"]);
      expect(hiddenLabels(page)).toEqual([]);
    });

    test("filters both covered toolbar buttons from the AntennaPod player, and nothing else", () => {
      const xml = readFileSync(new URL("./fixtures/antennapod-player.xml", import.meta.url), "utf8");
      const nodes = parseUiautomatorXml(xml, size);
      const under = paintedUnder(nodes, size);
      expect([...under].map(k => nodes[k]!.content_desc)).toEqual(["Search", "More options", "Download", "Download"]);
      const shown = nodes.filter((_, k) => !under.has(k)).map(n => n.content_desc);
      expect(shown.filter(d => d === "More options")).toHaveLength(1);
      expect(shown).toContain("Share");
    });

    test("leaves controls alone unless an identical one covers them", () => {
      const upper = panel(2, more());
      for (const above of [
        upper.replace("More options", "Close"),
        upper.replace("ImageView", "ImageButton"),
        upper.replace('content-desc="More options"', 'resource-id="app:id/menu" content-desc="More options"'),
        upper.replace('enabled="true"', 'enabled="false"'),
        upper.replace('clickable="true"', 'clickable="false"'),
        upper.replace('drawing-order="2"', 'drawing-order="0"'),
        panel(2, more("[974,152][1080,278]")),
      ]) expect(hiddenLabels(above + page)).toEqual([]);
      expect(hiddenLabels(panel(1, more() + more()))).toEqual([]);
    });

    test("leaves the page listed under partial overlays, sheets, dialogs and floating buttons", () => {
      const row = `<node class="android.widget.FrameLayout" content-desc="Download" bounds="[922,376][1048,502]" enabled="true" clickable="true"/>`;
      const under = panel(1, more() + row);
      const scrim = `<node resource-id="app:id/touch_outside" bounds="${full}" drawing-order="1" enabled="true" clickable="true"/>`;
      for (const above of [
        // A panel that covers only the top of the page.
        panel(2, more(), "[0,0][1080,400]"),
        // A bottom sheet and a dialog, each over a full-screen translucent scrim.
        panel(2, scrim + `<node text="Share" bounds="[0,1300][1080,2400]" drawing-order="2" scrollable="true"/>` + more("[975,1320][1080,1446]")),
        panel(2, scrim + `<node text="Delete?" bounds="[100,900][980,1500]" drawing-order="2"/>` + button("ok", "[700,1350][940,1470]", 3)),
        // A floating button in an otherwise empty full-screen container.
        panel(2, button("fab", "[880,2000][1040,2160]")),
      ]) expect(hiddenLabels(above + under)).toEqual([]);
    });
  });
});
