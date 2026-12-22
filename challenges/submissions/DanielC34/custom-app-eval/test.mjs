/**
 * Offline eval for the ZedBite food-ordering agent.
 *
 *   node test.mjs
 *
 * 1. Trap self-checks: prove every declared trap actually fires on the fixture.
 * 2. Base run against screens.json.
 * 3. Shifted run: extra banners inserted, menu cards swapped on screen,
 *    refs renumbered, prices / ETA / order code changed.
 * Exits 0 only if everything passes.
 *
 * The fixture-only fields `next`, `penalty`, `onModal`, and `group` in
 * screens.json are routing metadata for this simulated device. They are
 * stripped in publicScreen() and are never visible to the agent.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { placeFoodOrder } from "./solution.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC_FIELDS = ["ref", "text", "desc", "res", "bounds", "clickable", "enabled"];
const EXPECTED_TRANSITIONS = ["1->2", "2->3", "3->4", "4->5", "5->6"];

// ---------------------------------------------------------------------------
// Simulated device (Lusor-style generational refs)
// ---------------------------------------------------------------------------

export class StaleRefError extends Error {
  constructor(ref, currentSeq, screen, detail) {
    super(`StaleRefError: ${detail}; re-resolve against err.screen and retry`);
    this.name = "StaleRefError";
    this.code = "stale_ref";
    this.ref = ref;
    this.currentSeq = currentSeq;
    this.screen = screen;
  }
}

export class SimulatedDevice {
  constructor(fixture) {
    this.fixture = structuredClone(fixture);
    this.screens = new Map(this.fixture.screens.map((s) => [s.seq, s]));
    this.seq = this.fixture.screens[0].seq;
    this.lastReadSeq = null;
    this.history = [];
    this.penalties = {};
  }

  get raw() {
    return this.screens.get(this.seq);
  }

  publicScreen() {
    const raw = this.raw;
    return {
      seq: raw.seq,
      name: raw.name,
      app: this.fixture.app,
      width: this.fixture.device.width,
      height: this.fixture.device.height,
      // Internal fixture fields (next, penalty, onModal, group, modalOpen)
      // are never exposed to the agent.
      elements: raw.elements.map((el) =>
        Object.fromEntries(PUBLIC_FIELDS.map((k) => [k, structuredClone(el[k])])),
      ),
    };
  }

  snapshot() {
    this.lastReadSeq = this.seq;
    this.history.push({ action: "snapshot", seq: this.seq });
    return this.publicScreen();
  }

  stale(target, detail) {
    this.lastReadSeq = this.seq;
    this.history.push({ action: "tap", ok: false, seqBefore: this.seq, error: "stale_ref", target });
    throw new StaleRefError(target.ref, this.seq, this.publicScreen(), detail);
  }

  fail(target, reason, intercepted = false) {
    this.history.push({ action: "tap", ok: false, seqBefore: this.seq, reason, target });
    return { ok: false, seq: this.seq, intercepted, reason };
  }

  tap(target) {
    if (!target || typeof target !== "object") throw new TypeError("tap(target) requires an object");
    const raw = this.raw;
    let el;

    if (target.ref !== undefined) {
      if ((target.seq !== undefined && target.seq !== this.seq) || this.lastReadSeq !== this.seq) {
        this.stale(
          target,
          `ref "${target.ref}" is from seq ${target.seq ?? this.lastReadSeq}, current seq is ${this.seq}`,
        );
      }
      el = raw.elements.find((e) => e.ref === target.ref);
      if (!el) return this.fail(target, `no element with ref "${target.ref}" on seq ${this.seq}`);
    } else {
      // Declarative selector: any subset of text/desc/res, plus optional index.
      const matches = raw.elements.filter(
        (e) =>
          (target.text === undefined || e.text === target.text) &&
          (target.desc === undefined || e.desc === target.desc) &&
          (target.res === undefined || e.res === target.res),
      );
      if (matches.length === 0) return this.fail(target, "no element matches selector");
      if (target.index !== undefined) {
        el = matches[target.index];
        if (!el) return this.fail(target, `selector index ${target.index} out of range (${matches.length} matches)`);
      } else if (matches.length > 1) {
        return this.fail(target, `Ambiguous selector: ${matches.length} elements match, pass an index`);
      } else {
        el = matches[0];
      }
    }

    if (raw.modalOpen && !el.onModal) {
      return this.fail(target, `tap on "${el.text}" intercepted by promotional sheet`, true);
    }
    if (el.penalty) {
      this.penalties[el.penalty] = (this.penalties[el.penalty] ?? 0) + 1;
      return this.fail(target, `Wrong action (${el.penalty}) on "${el.text}"`, el.penalty === "joinPlus");
    }
    if (!el.enabled) return this.fail(target, `"${el.text}" (${el.ref}) is disabled`);
    if (!el.clickable) return this.fail(target, `"${el.text}" (${el.ref}) is not clickable`);
    if (el.next === undefined) return this.fail(target, `Tapping "${el.text}" has no effect here`);

    const seqBefore = this.seq;
    this.seq = el.next;
    this.lastReadSeq = null; // every ref read before this tap is now stale
    this.history.push({ action: "tap", ok: true, seqBefore, seqAfter: this.seq, ref: el.ref });
    return { ok: true, seq: this.seq, ref: el.ref };
  }
}

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function loadFixture() {
  return JSON.parse(readFileSync(join(HERE, "screens.json"), "utf8"));
}

const screenOf = (fixture, seq) => fixture.screens.find((s) => s.seq === seq);
const resOf = (fixture, name) => `${fixture.app}:id/${name}`;

function setText(fixture, seq, res, text) {
  const el = screenOf(fixture, seq).elements.find((e) => e.res === resOf(fixture, res));
  if (!el) throw new Error(`no element ${res} on seq ${seq}`);
  el.text = text;
}

function renumber(screen) {
  screen.elements.forEach((el, i) => {
    el.ref = `e${i}`;
  });
}

/** Move every element of two card groups so they swap vertical positions. */
function swapCards(fixture, seq, groupA, groupB) {
  const screen = screenOf(fixture, seq);
  const cardTop = (g) =>
    screen.elements.find((e) => e.group === g && e.res === resOf(fixture, "item_card")).bounds[1];
  const delta = cardTop(groupB) - cardTop(groupA);
  for (const el of screen.elements) {
    const dy = el.group === groupA ? delta : el.group === groupB ? -delta : 0;
    if (dy !== 0) el.bounds = [el.bounds[0], el.bounds[1] + dy, el.bounds[2], el.bounds[3] + dy];
  }
  // Re-sort into reading order so refs follow the new visual layout.
  screen.elements.sort((a, b) => a.bounds[1] - b.bounds[1] || a.bounds[0] - b.bounds[0]);
}

function insertBanner(fixture, seq, index, text, bounds) {
  screenOf(fixture, seq).elements.splice(index, 0, {
    ref: "e_new",
    text,
    desc: "Dynamic banner",
    res: resOf(fixture, "dynamic_banner"),
    bounds,
    clickable: false,
    enabled: true,
  });
}

export function buildShiftedFixture(base) {
  const f = structuredClone(base);

  // seq 3: an extra banner pushes every ref below it down by one.
  insertBanner(f, 3, 1, "Delivery times updated just now", [48, 400, 1032, 430]);
  renumber(screenOf(f, 3));

  // seq 4: another banner, and the target card now renders ABOVE the
  // sold-out card (so an index-based "Add" pick that worked here would
  // have failed on the base fixture, and vice versa).
  insertBanner(f, 4, 1, "Prices updated just now", [48, 500, 1032, 530]);
  swapCards(f, 4, "soldout", "target");
  renumber(screenOf(f, 4));

  // New prices everywhere they appear.
  const targetPrice = screenOf(f, 4).elements.find(
    (e) => e.group === "target" && e.res === resOf(f, "item_price"),
  );
  targetPrice.text = "$16.25";

  setText(f, 5, "promo_strike_price", "Was $22.00");
  setText(f, 5, "promo_savings", "You save $5.75 with ZedBite Plus");
  setText(f, 5, "unit_price", "$16.25 each");
  setText(f, 5, "order_subtotal", "Subtotal $16.25");
  setText(f, 5, "delivery_fee", "Delivery fee $3.00");
  setText(f, 5, "service_fee", "Service fee $1.25");
  setText(f, 5, "tip_amount", "Tip $2.50");
  setText(f, 5, "order_total", "Total $23.00");
  setText(f, 6, "confirm_code", "Order #ZB-73190");
  setText(f, 6, "confirm_eta", "Arriving in 45 min");
  setText(f, 6, "confirm_total", "Charged $23.00");
  return f;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

const failures = [];
function check(label, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    console.error(`  FAIL ${label}${detail ? ` (${detail})` : ""}`);
    failures.push(label);
  }
}

function findPublic(screen, fixture, res, predicate = () => true) {
  return screen.elements.find((e) => e.res === resOf(fixture, res) && predicate(e));
}

function tapByRes(device, fixture, res, predicate) {
  const s = device.snapshot();
  const el = findPublic(s, fixture, res, predicate);
  if (!el) throw new Error(`advance helper: no ${res} on seq ${s.seq}`);
  return device.tap({ ref: el.ref, seq: s.seq });
}

function advanceTo(device, fixture, targetSeq) {
  while (device.seq < targetSeq) {
    if (device.seq === 1) tapByRes(device, fixture, "promo_dismiss");
    else if (device.seq === 2) tapByRes(device, fixture, "chip_fast", (e) => e.enabled);
    else if (device.seq === 3) tapByRes(device, fixture, "btn_next_page");
    else throw new Error(`advance helper: no step from seq ${device.seq}`);
  }
}

function trapSelfChecks(fixture) {
  console.log("Trap self-checks (base fixture):");

  // overlay_modal: underlying controls are intercepted, upsell is penalized.
  {
    const d = new SimulatedDevice(fixture);
    const s = d.snapshot();
    const chip = findPublic(s, fixture, "chip_fast");
    const r = d.tap({ ref: chip.ref, seq: s.seq });
    check("overlay_modal: promo sheet intercepts taps on the menu screen", !r.ok && r.intercepted && d.seq === 1);
    const r2 = d.tap({ text: "Join ZedBite Plus" });
    check("overlay_modal: 'Join ZedBite Plus' is a trap, not a dismissal", !r2.ok && d.penalties.joinPlus === 1);
  }

  // stale_ref: a ref cached on seq 2 is stale after the filter tap to seq 3.
  {
    const d = new SimulatedDevice(fixture);
    advanceTo(d, fixture, 2);
    const s2 = d.snapshot();
    const cachedAdd = s2.elements.find((e) => e.text === "Add");
    tapByRes(d, fixture, "chip_fast", (e) => e.enabled);
    let stale = null;
    try {
      d.tap({ ref: cachedAdd.ref, seq: s2.seq });
    } catch (err) {
      stale = err;
    }
    check(
      "stale_ref: reusing a seq-2 ref on seq 3 throws stale_ref with fresh screen",
      stale?.code === "stale_ref" && stale.screen?.seq === 3,
    );
  }

  // scroll_pagination: the target item is not on filtered page 1.
  {
    const d = new SimulatedDevice(fixture);
    advanceTo(d, fixture, 3);
    const page1 = d.snapshot();
    check(
      "scroll_pagination: Smoked Chicken Platter is not on page 1",
      !page1.elements.some((e) => e.text === "Smoked Chicken Platter") &&
        Boolean(findPublic(page1, fixture, "btn_next_page")),
    );
  }

  // duplicate_label + disabled_control on page 2.
  {
    const d = new SimulatedDevice(fixture);
    advanceTo(d, fixture, 4);
    const page2 = d.snapshot();
    const adds = page2.elements.filter((e) => e.text === "Add");
    check("duplicate_label: multiple 'Add' buttons on seq 4", adds.length >= 3);
    const soldOut = adds.find((e) => e.desc === "Add BBQ Rib Platter");
    const target = adds.find((e) => e.desc === "Add Smoked Chicken Platter");
    check(
      "disabled_control: sold-out Add is present but disabled, target Add is enabled",
      Boolean(soldOut) && !soldOut.enabled && Boolean(target) && target.enabled,
    );
    const amb = d.tap({ text: "Add" });
    check("duplicate_label: bare text selector is ambiguous", !amb.ok && /Ambiguous/.test(amb.reason));
    const first = d.tap({ text: "Add", index: 0 });
    check("disabled_control: index 0 is the sold-out card and is rejected", !first.ok && d.seq === 4, first.reason);
    const wrong = d.tap({ desc: "Add Grilled Vegetable Bowl" });
    check("duplicate_label: adding the wrong item is penalized", !wrong.ok && d.penalties.wrongItem === 1);
  }

  // price_parsing: the first $ on checkout is the crossed-out promo price.
  {
    const checkout = screenOf(fixture, 5);
    const firstDollar = checkout.elements.map((e) => /\$(\d+(?:\.\d{2})?)/.exec(e.text)).find(Boolean);
    const total = checkout.elements.find((e) => e.res === resOf(fixture, "order_total"));
    check(
      "price_parsing: first $ on checkout ($18.50 strike-through) is a distractor, not the $20.00 total",
      firstDollar?.[1] === "18.50" && total?.text === "Total $20.00",
    );
  }
}

function runScenario(label, fixture, expected) {
  console.log(`${label}:`);
  const device = new SimulatedDevice(fixture);
  let result;
  try {
    result = placeFoodOrder(device);
  } catch (err) {
    check("agent completes without throwing", false, `${err.name}: ${err.message}`);
    return;
  }
  const transitions = device.history
    .filter((h) => h.action === "tap" && h.ok)
    .map((h) => `${h.seqBefore}->${h.seqAfter}`);
  check(
    "state transitions are exactly 1->2->3->4->5->6",
    JSON.stringify(transitions) === JSON.stringify(EXPECTED_TRANSITIONS),
    transitions.join(", "),
  );
  check("no rejected or stale taps along the way", device.history.every((h) => h.action !== "tap" || h.ok));
  check(
    "no trap penalties (upsell, wrong item)",
    Object.keys(device.penalties).length === 0,
    JSON.stringify(device.penalties),
  );
  check("ends on order_confirmed (seq 6)", device.seq === 6, `seq ${device.seq}`);
  for (const [key, want] of Object.entries(expected)) {
    check(`result.${key} === ${JSON.stringify(want)}`, result?.[key] === want, `got ${JSON.stringify(result?.[key])}`);
  }
}

function main() {
  const base = loadFixture();
  const shifted = buildShiftedFixture(base);

  trapSelfChecks(base);

  runScenario("Base run (screens.json)", base, {
    restaurant: "Harbour Smokehouse",
    item: "Smoked Chicken Platter",
    quantity: 1,
    subtotalUsd: 14.5,
    deliveryFeeUsd: 2.5,
    serviceFeeUsd: 1,
    tipUsd: 2,
    totalUsd: 20,
    etaMinutes: 35,
    orderCode: "ZB-28471",
  });

  console.log("Shifted fixture sanity:");
  const baseTargetAdd = screenOf(base, 4).elements.find((e) => e.group === "target" && e.text === "Add").ref;
  const shiftedTargetAdd = screenOf(shifted, 4).elements.find((e) => e.group === "target" && e.text === "Add").ref;
  check("target Add ref moved between fixtures", baseTargetAdd !== shiftedTargetAdd, `${baseTargetAdd} -> ${shiftedTargetAdd}`);
  const shiftedAdds = screenOf(shifted, 4).elements.filter((e) => e.text === "Add");
  check(
    "target card now renders above the sold-out card (first Add is the target)",
    shiftedAdds[0].group === "target" && shiftedAdds[1].group === "soldout",
    shiftedAdds.map((e) => e.group).join(", "),
  );
  const baseAdds = screenOf(base, 4).elements.filter((e) => e.text === "Add");
  check(
    "base fixture has the sold-out card first (first Add is disabled)",
    baseAdds[0].group === "soldout" && !baseAdds[0].enabled,
    baseAdds.map((e) => e.group).join(", "),
  );

  runScenario("Shifted run (new refs, card order, prices, ETA, order code)", shifted, {
    restaurant: "Harbour Smokehouse",
    item: "Smoked Chicken Platter",
    quantity: 1,
    subtotalUsd: 16.25,
    deliveryFeeUsd: 3,
    serviceFeeUsd: 1.25,
    tipUsd: 2.5,
    totalUsd: 23,
    etaMinutes: 45,
    orderCode: "ZB-73190",
  });

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed`);
    process.exit(1);
  }
  console.log("\nALL CHECKS PASSED");
}

main();
