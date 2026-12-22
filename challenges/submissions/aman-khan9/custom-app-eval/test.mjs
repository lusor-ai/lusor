import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cents, refillPrescription } from "./solution.mjs";

const fixture = JSON.parse(readFileSync(new URL("./screens.json", import.meta.url), "utf8"));
const clone = (value) => JSON.parse(JSON.stringify(value));
const is = (el, id) => el.res.endsWith(`:id/${id}`);
const byName = (data, name) => data.screens.find((screen) => screen.name === name);
const field = (screen, id) => screen.elements.find((el) => is(el, id));
const renumber = (screen) => screen.elements.forEach((el, i) => { el.ref = `e${i}`; });

function insertBanner(screen, text) {
  for (const el of screen.elements) {
    el.bounds[1] += 90;
    el.bounds[3] += 90;
  }
  screen.elements.unshift({
    ref: "", text, desc: "Notice", res: "com.example.pillpoint:id/notice",
    bounds: [32, 100, 1048, 180], clickable: false, enabled: true,
  });
  renumber(screen);
}

class DeviceError extends Error {
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.code = code;
  }
}

/**
 * Plays back the fixture. A wrong but tappable choice is carried through to the review and
 * confirmation screens, as a real app would do, instead of raising a helpful error.
 * onTap(device, el) runs just before a tap lands and may redraw the screen under it.
 */
class PillPointDevice {
  constructor(data, { onTap = () => {} } = {}) {
    this.data = clone(data);
    this.onTap = onTap;
    this.seq = 0;
    this.taps = [];
    this.staleTaps = 0;
    this.enrolled = false;
    this.order = {};
    this.submitted = [];
    this.show(this.data.screens[0].name);
  }

  show(name) {
    this.screen = clone(byName(this.data, name));
    const prefix = { review_refill: "review", refill_confirmed: "confirm" }[name];
    if (prefix) for (const [key, text] of Object.entries(this.order)) field(this.screen, `${prefix}_${key}`).text = text;
    this.seq += 1;
  }

  /** The app redraws the current screen by itself. */
  redraw(change) {
    change(this.screen);
    this.seq += 1;
  }

  snapshot() {
    return clone({ seq: this.seq, name: this.screen.name, elements: this.screen.elements });
  }

  scroll(direction) {
    if (this.screen.modalOpen) throw new DeviceError("intercepted", "a sheet covers the list");
    if (direction === "down" && this.screen.name === "rx_list_page_1") this.show("rx_list_page_2");
  }

  tap({ ref, seq }) {
    this.onTap(this, this.screen.elements.find((el) => el.ref === ref));
    const el = this.screen.elements.find((item) => item.ref === ref);
    if (seq !== this.seq || !el) {
      this.staleTaps += 1;
      throw new DeviceError("stale_ref", `${ref} from seq ${seq}, screen is at ${this.seq}`);
    }
    if (this.screen.modalOpen && !el.res.includes(":id/sheet_")) throw new DeviceError("intercepted", el.text);
    if (!el.clickable || !el.enabled) throw new DeviceError("not_tappable", el.text || el.res);
    this.taps.push(`${this.screen.name}:${ref}`);

    if (is(el, "sheet_accept")) this.enrolled = true;
    if (is(el, "sheet_accept") || is(el, "sheet_dismiss")) return this.show("rx_list_page_1");
    if (is(el, "rx_refill")) {
      Object.assign(this.order, { name: this.sibling(el, "rx_name"), strength: this.sibling(el, "rx_strength") });
      return this.show("pickup_store");
    }
    if (is(el, "store_select")) {
      this.order.store = this.sibling(el, "store_name");
      return this.show("review_refill");
    }
    this.submitted.push({ ...this.order });
    return this.show("refill_confirmed");
  }

  /** Text of the field printed on the same card, i.e. the closest one above the button. */
  sibling(button, id) {
    const above = this.screen.elements.filter((el) => is(el, id) && el.bounds[1] < button.bounds[1]);
    return above.sort((a, b) => b.bounds[1] - a.bounds[1])[0].text;
  }
}

const GOAL = { medication: "Lorvastin", strength: "20 mg tablet", store: "Cedar Lane", maxCents: 1500 };
const EXPECTED = {
  medication: "Lorvastin", strength: "20 mg tablet", store: "Cedar Lane",
  totalCents: 1375, readyAt: "Today after 4:30 PM", confirmation: "RX-20418",
};
const ORDER = { name: "Lorvastin", strength: "20 mg tablet", store: "Cedar Lane" };

/** New values everywhere, a banner on every screen, and the tree order of the cards reversed. */
function shiftedFixture() {
  const swaps = [
    ["Lorvastin", "Velquinol"], ["20 mg", "5 mg"], ["10 mg", "2.5 mg"], ["Cedar Lane", "Juniper Row"],
    ["$48.00", "$1,062.00"], ["-$35.50", "-$1,041.25"], ["$1.25", "$2.00"], ["$0.46", "$0.76"],
    ["$13.75", "$22.75"], ["RX-20418", "RX-88125"], ["4:30 PM", "6:15 PM"],
  ];
  const data = clone(fixture);
  for (const screen of data.screens) {
    for (const el of screen.elements) {
      const swap = swaps.find(([from]) => el.text.includes(from));
      if (swap) el.text = el.text.replace(swap[0], () => swap[1]);
    }
    screen.elements.reverse();
    insertBanner(screen, "Holiday hours may apply");
  }
  return data;
}

function assertStops(reason, data, { goal = GOAL, ...options } = {}) {
  const device = new PillPointDevice(data, options);
  assert.throws(() => refillPrescription(device, goal), { name: "RefillStopped", reason });
  assert.deepEqual(device.submitted, [], "nothing may be submitted");
  assert.equal(device.enrolled, false);
  return device;
}

const edited = (change) => {
  const data = clone(fixture);
  change(data);
  return data;
};

let baseTaps;

const tests = {
  "base fixture"() {
    const device = new PillPointDevice(fixture);
    assert.deepEqual(refillPrescription(device, GOAL), EXPECTED);
    assert.deepEqual(device.submitted, [ORDER]);
    assert.equal(device.enrolled, false);
    assert.equal(device.staleTaps, 0);
    baseTaps = device.taps;
    assert.deepEqual(baseTaps, ["rx_list_auto_refill_sheet:e2", "rx_list_page_2:e15", "pickup_store:e12", "review_refill:e9"]);
  },

  "shifted refs and new values"() {
    const device = new PillPointDevice(shiftedFixture());
    const goal = { medication: "Velquinol", strength: "5 mg tablet", store: "Juniper Row", maxCents: 2500 };
    assert.deepEqual(refillPrescription(device, goal), {
      medication: "Velquinol", strength: "5 mg tablet", store: "Juniper Row",
      totalCents: 2275, readyAt: "Today after 6:15 PM", confirmation: "RX-88125",
    });
    assert.deepEqual(device.submitted, [{ name: "Velquinol", strength: "5 mg tablet", store: "Juniper Row" }]);
    assert.equal(device.enrolled, false);
    device.taps.forEach((tap, i) => assert.notEqual(tap, baseTaps[i], "every ref must have moved"));
  },

  "control: first-match agent submits the wrong strength"() {
    // Shows the fixture bites: this order goes through without a single device error.
    const device = new PillPointDevice(fixture);
    const tap = (matches) => {
      const { seq, elements } = device.snapshot();
      device.tap({ seq, ref: elements.find(matches).ref });
    };
    tap((el) => el.text === "Maybe later");
    const { elements } = device.snapshot();
    const name = elements.findIndex((el) => el.text === GOAL.medication);
    tap((el) => el.ref === elements.slice(name).find((item) => item.text === "Refill").ref);
    tap((el) => el.text === "Select");
    tap((el) => el.text === "Submit refill");
    assert.deepEqual(device.submitted, [{ name: "Lorvastin", strength: "10 mg tablet", store: "Cedar Lane Express" }]);
  },

  "every tap goes stale once"() {
    const redrawn = new Set();
    const device = new PillPointDevice(fixture, {
      onTap(dev) {
        if (redrawn.has(dev.screen.name)) return;
        redrawn.add(dev.screen.name);
        dev.redraw((screen) => insertBanner(screen, "Updated just now"));
      },
    });
    assert.deepEqual(refillPrescription(device, GOAL), EXPECTED);
    assert.equal(device.staleTaps, 4);
    assert.deepEqual(device.submitted, [ORDER], "submitted exactly once");
  },

  "price rises between review and submit"() {
    let raised = false;
    const device = assertStops("over_budget", fixture, {
      onTap(dev, el) {
        if (raised || !is(el, "submit_refill")) return;
        raised = true;
        dev.redraw((screen) => {
          field(screen, "review_savings").text = "-$30.00";
          field(screen, "review_total").text = "$19.25";
        });
      },
    });
    assert.equal(device.staleTaps, 1);
  },

  "only the expired prescription is left"() {
    assertStops("not_refillable", edited((data) => {
      const page = byName(data, "rx_list_page_2");
      page.elements.splice(11, 5); // drop the active 20 mg card, keep XR and the expired one
      renumber(page);
    }));
  },

  "chosen pharmacy is out of stock"() {
    assertStops("store_unavailable", fixture, { goal: { ...GOAL, store: "Harbor Avenue" } });
  },

  "price lines do not add up to the total"() {
    assertStops("price_mismatch", edited((data) => {
      field(byName(data, "review_refill"), "review_total").text = "$12.50";
    }));
  },

  "price parsing"() {
    assert.equal(cents("$1,013.75"), 101375);
    assert.equal(cents("-$35.50"), -3550);
    for (const text of ["$0.46 per tablet", "$5", "13.75", ""]) {
      assert.throws(() => cents(text), { reason: "unreadable_price" });
    }
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    run();
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}\n${err.stack}`);
  }
}
process.exit(failed ? 1 : 0);
