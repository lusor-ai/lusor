import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buyCard } from "./solution.mjs";

const ID = "com.example.slabmarket:id/";
const base = JSON.parse(readFileSync(new URL("./screens.json", import.meta.url), "utf8"));

// The one tap that moves each screen forward.
const NEXT_TAP = {
  1: (el) => el.res === ID + "promo_dismiss",
  2: (el) => el.res === ID + "chip_graded",
  3: (el) => el.res === ID + "card_title" && el.text === "Ember Drake #12",
  4: (el) => el.res === ID + "btn_buy" && el.desc === "Buy listing: Grade 9",
  5: (el) => el.res === ID + "btn_place_order",
};

// A fake phone. Refs only work with the seq of the latest snapshot.
class FakeDevice {
  constructor(fixture) {
    this.screens = structuredClone(fixture.screens);
    this.position = 0;
    this.snapshotSeq = null;
    this.path = [this.screens[0].seq];
    this.badTaps = [];
  }

  get screen() {
    return this.screens[this.position];
  }

  snapshot() {
    this.snapshotSeq = this.screen.seq;
    return structuredClone(this.screen);
  }

  tap({ ref, seq }) {
    if (seq !== this.screen.seq || this.snapshotSeq !== this.screen.seq) {
      const err = new Error(`Stale ref "${ref}" from seq ${seq}; current seq is ${this.screen.seq}`);
      err.code = "stale_ref";
      throw err;
    }
    const el = this.screen.elements.find((item) => item.ref === ref);
    if (!el) throw new Error(`No element "${ref}" on seq ${seq}`);

    let reason = null;
    if (this.screen.modalOpen && el.res !== ID + "promo_dismiss") reason = "blocked by the promo sheet";
    else if (!el.enabled) reason = "disabled";
    else if (!el.clickable) reason = "not clickable";
    else if (!NEXT_TAP[this.screen.seq]?.(el)) reason = "wrong target";

    if (reason) {
      this.badTaps.push(`seq ${seq}: "${el.text}" (${el.desc}) is ${reason}`);
      return { ok: false, reason };
    }
    this.position += 1;
    this.path.push(this.screen.seq);
    return { ok: true };
  }
}

function setText(fixture, seq, id, text) {
  const screen = fixture.screens.find((item) => item.seq === seq);
  screen.elements.find((el) => el.res === ID + id).text = text;
}

// Adds a banner at the top of a screen, which moves every ref down by one.
function insertBanner(fixture, seq) {
  const { elements } = fixture.screens.find((item) => item.seq === seq);
  elements.unshift({
    ref: "e0",
    text: "Weekend sale: save $20",
    desc: "Sale banner",
    res: ID + "sale_banner",
    bounds: [48, 40, 1032, 120],
    clickable: false,
    enabled: true,
  });
  elements.forEach((el, index) => {
    el.ref = `e${index}`;
  });
}

// Same flow with shifted refs, new prices, and a new order code.
function shiftedFixture() {
  const fixture = structuredClone(base);
  for (const seq of [2, 3, 4, 5]) insertBanner(fixture, seq);
  setText(fixture, 5, "old_price", "$175.00");
  setText(fixture, 5, "item_price", "$131.75");
  setText(fixture, 5, "shipping", "+ $6.25 shipping");
  setText(fixture, 5, "order_total", "Total: $138.00");
  setText(fixture, 6, "confirm_code", "Order #SM-3390");
  setText(fixture, 6, "confirm_total", "Total charged: $138.00");
  return fixture;
}

// The item alone is under $150, but shipping pushes the total over.
function overBudgetFixture() {
  const fixture = structuredClone(base);
  setText(fixture, 5, "item_price", "$144.00");
  setText(fixture, 5, "shipping", "+ $9.50 shipping");
  setText(fixture, 5, "order_total", "Total: $153.50");
  return fixture;
}

const runs = [
  {
    name: "base fixture",
    fixture: base,
    path: [1, 2, 3, 4, 5, 6],
    expected: { purchased: true, totalUsd: 132.5, orderCode: "SM-2071" },
  },
  {
    name: "shifted refs and new prices",
    fixture: shiftedFixture(),
    path: [1, 2, 3, 4, 5, 6],
    expected: { purchased: true, totalUsd: 138, orderCode: "SM-3390" },
  },
  {
    name: "over budget, must not buy",
    fixture: overBudgetFixture(),
    path: [1, 2, 3, 4, 5],
    expected: { purchased: false, totalUsd: 153.5, orderCode: null },
  },
];

let failed = false;
for (const run of runs) {
  const device = new FakeDevice(run.fixture);
  try {
    const result = buyCard(device);
    assert.deepEqual(device.badTaps, [], `bad taps: ${device.badTaps.join("; ")}`);
    assert.deepEqual(device.path, run.path, `screens visited: ${device.path.join(" -> ")}, expected ${run.path.join(" -> ")}`);
    assert.deepEqual(result, run.expected, `returned ${JSON.stringify(result)}, expected ${JSON.stringify(run.expected)}`);
    console.log(`PASS: ${run.name}`);
  } catch (err) {
    failed = true;
    console.error(`FAIL: ${run.name}\n  - ${err.message.split("\n")[0]}`);
  }
}
process.exit(failed ? 1 : 0);
