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

    test("hides covered toolbar twins and Download rows from the AntennaPod player, keeping player controls", () => {
      const xml = readFileSync(new URL("./fixtures/antennapod-player.xml", import.meta.url), "utf8");
      const nodes = parseUiautomatorXml(xml, size);
      const under = paintedUnder(nodes, size);
      const hiddenDescs = [...under].map(k => nodes[k]!.content_desc).filter(Boolean);
      // Hidden actionable controls: the two toolbar twins and the two Downloads.
      const hiddenControlDescs = [...under]
        .filter(k => nodes[k]!.flags?.clickable || nodes[k]!.flags?.long_clickable)
        .map(k => nodes[k]!.content_desc)
        .filter(Boolean)
        .sort();
      expect(hiddenControlDescs).toEqual(["Download", "Download", "More options", "Search"]);
      // The lower queue rows' labels are also covered by the player and hidden.
      expect([...hiddenDescs].sort()).toEqual([
        "December 15, 2026",
        "December 22, 2026",
        "Download",
        "Download",
        "Duration: 29\u00a0minutes",
        "Duration: 31\u00a0minutes",
        "Ferry Tales",
        "Mini-Stories: Volume 23",
        "More options",
        "Position: 0\u00a0minutes",
        "Search",
      ]);
      expect(hiddenDescs).toContain("Search");
      expect(hiddenDescs).toContain("More options");
      expect(hiddenDescs.filter(d => d === "Download")).toHaveLength(2);
      const shown = nodes.filter((_, k) => !under.has(k)).map(n => n.content_desc);
      expect(shown.filter(d => d === "Download")).toHaveLength(0);
      expect(shown.filter(d => d === "More options")).toHaveLength(1);
      for (const label of [
        "Back",
        "Add to favorites",
        "Set sleep timer",
        "Share",
        "More options",
        "Playback speed",
        "Rewind",
        "Pause",
        "Fast-forward",
        "Skip episode",
      ]) expect(shown).toContain(label);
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

  test("does not hide a lower Download under scrims, sheets, dialogs, FABs or empty containers", () => {
    const download = `<node class="android.widget.FrameLayout" resource-id="app:id/secondaryActionButton" content-desc="Download" bounds="[922,376][1048,502]" drawing-order="4" enabled="true" clickable="true"/>`;
    const lower = panel(1, button("search", slot, 2) + download);
    const scrim = `<node resource-id="app:id/touch_outside" bounds="${full}" drawing-order="2" enabled="true" clickable="true"/>`;
    const labeledScrim = `<node resource-id="app:id/touch_outside" content-desc="Dismiss" bounds="${full}" drawing-order="2" enabled="true" clickable="true"/>`;
    const twoBottomButtons = panel(2, scrim + button("one", "[120,1400][480,1560]", 2) + button("two", "[600,1800][960,1960]", 3));
    const wideBottomSheet = panel(2, scrim + `<node class="android.widget.ScrollView" bounds="[0,1350][1080,2400]" drawing-order="2" scrollable="true"/>` + button("cancel", "[80,1420][380,1540]", 3) + button("apply", "[700,1420][1000,1540]", 4));
    const centeredDialog = panel(2, scrim + button("cancel", "[200,900][500,1060]", 2) + button("ok", "[580,1120][940,1280]", 3));
    const wideCenteredDialog = panel(2, scrim + `<node text="Delete?" bounds="[100,900][980,1000]" drawing-order="2"/>` + button("cancel", "[80,1100][380,1220]", 3) + button("ok", "[700,1100][1000,1220]", 4));
    const fabOnly = panel(2, button("fab", "[880,2000][1040,2160]", 2));
    const labeledScrimWithFab = panel(2, labeledScrim + button("fab", "[880,2000][1040,2160]", 3));
    const emptyContainer = panel(2, `<node class="android.widget.FrameLayout" bounds="${full}" drawing-order="2"/>`);
    for (const above of [twoBottomButtons, wideBottomSheet, centeredDialog, wideCenteredDialog, fabOnly, labeledScrimWithFab, emptyContainer]) {
      const nodes = parseUiautomatorXml(`<hierarchy><node bounds="${full}">${above + lower}</node></hierarchy>`, size);
      const under = paintedUnder(nodes, size);
      expect(under.size).toBe(0);
      expect(nodes.filter((_, k) => !under.has(k)).map(n => n.content_desc).filter(d => d === "Download")).toEqual(["Download"]);
    }
  });

  test("does not hide a lower control under a wide horizontal dialog or sheet overlapping its row", () => {
    const rowAction = button("row_action", "[100,1430][300,1530]", 2);
    const keepTop = button("search", slot, 3);
    const lower = panel(1, keepTop + rowAction);
    const scrim = `<node resource-id="app:id/touch_outside" bounds="${full}" drawing-order="1" enabled="true" clickable="true"/>`;
    const wideSheet = panel(2, scrim + button("cancel", "[60,1420][360,1540]", 2) + button("confirm", "[720,1420][1020,1540]", 3));
    const nodes = parseUiautomatorXml(`<hierarchy><node bounds="${full}">${wideSheet + lower}</node></hierarchy>`, size);
    expect(paintedUnder(nodes, size).size).toBe(0);
  });

  test("hides an upper covered Download under a full-screen rich overlay with controls in distinct zones", () => {
    const download = `<node class="android.widget.FrameLayout" resource-id="app:id/secondaryActionButton" content-desc="Download" bounds="[922,376][1048,502]" drawing-order="4" enabled="true" clickable="true"/>`;
    const cover = `<node class="androidx.recyclerview.widget.RecyclerView" bounds="[0,300][1080,1793]" drawing-order="2" scrollable="true"/>`;
    const top = button("top", "[200,132][326,258]", 3);
    const bottom = button("bottom", "[200,1900][326,2026]", 4);
    const above = panel(2, cover + top + bottom);
    const lower = panel(1, download);
    const nodes = parseUiautomatorXml(`<hierarchy><node bounds="${full}">${above + lower}</node></hierarchy>`, size);
    const under = paintedUnder(nodes, size);
    expect([...under].map(k => nodes[k]!.content_desc)).toEqual(["Download"]);
  });

  test("hides a lower control covered >= 90% around its center by a full-screen rich overlay", () => {
    // Leaves a small uncovered slit around center (500,500) so only the 90% area rule triggers.
    const target = button("target", "[400,400][600,600]", 2);
    const left = `<node class="android.widget.ImageView" bounds="[400,400][495,600]" drawing-order="2"/>`;
    const right = `<node class="android.widget.ImageView" bounds="[505,400][600,600]" drawing-order="3"/>`;
    const top = button("top", "[200,132][326,258]", 4);
    const bottom = button("bottom", "[200,1900][326,2026]", 5);
    const above = panel(2, left + right + top + bottom);
    const lower = panel(1, target);
    const nodes = parseUiautomatorXml(`<hierarchy><node bounds="${full}">${above + lower}</node></hierarchy>`, size);
    const under = paintedUnder(nodes, size);
    expect([...under].map(k => nodes[k]!.resource_id)).toEqual(["app:id/target"]);
  });
});
