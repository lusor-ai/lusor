/**
 * Offline test for the RoadNest car-rental eval (Track 2, custom-app-eval).
 *
 *   node challenges/submissions/adityay04/custom-app-eval/test.mjs
 *
 * Coverage:
 *   1. Trap self-checks proving each declared failure mode fires on screens.json.
 *   2. Base run against screens.json with exact transitions and summary.
 *   3. Shifted run: extra banners inserted on active screens, refs renumbered,
 *      car/location names, prices, and confirmation code changed.
 *   4. Stale-ref recovery: inject one transient StaleRefError and verify retry.
 *   5. Arithmetic guard: corrupted checkout total must make the agent fail loudly.
 *
 * Exits 0 only when every check passes.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AgentError, bookRental, parseUsdCents } from "./solution.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(readFileSync(join(HERE, "screens.json"), "utf8"));
const PUBLIC_FIELDS = ["ref", "text", "desc", "res", "bounds", "clickable", "enabled"];
const EXPECTED_TRANSITIONS = ["1->2", "2->3", "3->4", "4->5", "5->6"];

export const EXPECTED_BASE = Object.freeze({
  car: "Compact Hybrid",
  pickupLocation: "Harbor City",
  days: 3,
  baseRateUsd: 174,
  taxesUsd: 31,
  totalUsd: 205,
  confirmationCode: "RN-48213",
});

export const EXPECTED_SHIFTED = Object.freeze({
  car: "City Hybrid",
  pickupLocation: "Lakeside",
  days: 3,
  baseRateUsd: 201,
  taxesUsd: 36,
  totalUsd: 237,
  confirmationCode: "RN-90574",
});

const SHIFTED_TASK = Object.freeze({
  location: "Lakeside",
  days: 3,
  filter: "Free cancellation",
  targetCar: "City Hybrid",
});

// ---------------------------------------------------------------------------
// Simulated Lusor-style device
// ---------------------------------------------------------------------------

export class StaleRefError extends Error {
  constructor({ ref, expectedSeq, currentSeq, screen, reason }) {
    super(`StaleRefError: ${reason}; re-resolve against err.screen and retry`);
    this.name = "StaleRefError";
    this.code = "stale_ref";
    this.ref = ref;
    this.expectedSeq = expectedSeq;
    this.currentSeq = currentSeq;
    this.current_seq = currentSeq;
    this.screen = screen;
  }
}

export class SimulatedDevice {
  constructor(fixture, options = {}) {
    this.fixture = structuredClone(fixture);
    this.screens = new Map(this.fixture.screens.map((s) => [s.seq, s]));
    this.seq = this.fixture.screens[0].seq;
    this.lastReadSeq = null;
    this.snapshotValid = false;
    this.injectStaleOnce = Boolean(options.injectStaleOnce);
    this.history = [];
    this.staleErrorCount = 0;
    this.interceptedCount = 0;
    this.disabledAttempts = 0;
    this.ambiguousAttempts = 0;
  }

  _raw() {
    const raw = this.screens.get(this.seq);
    if (!raw) throw new Error(`SimulatedDevice: missing screen for seq ${this.seq}`);
    return raw;
  }

  _isRes(el, name) {
    return el.res === `${this.fixture.app}:id/${name}`;
  }

  _publicScreen(seq = this.seq) {
    const raw = this.screens.get(seq);
    if (!raw) throw new Error(`SimulatedDevice: missing screen for seq ${seq}`);
    return {
      seq: raw.seq,
      name: raw.name,
      app: this.fixture.app,
      width: this.fixture.device?.width ?? 1080,
      height: this.fixture.device?.height ?? 2400,
      elements: raw.elements.map((el) =>
        Object.fromEntries(PUBLIC_FIELDS.map((k) => [k, structuredClone(el[k])]))
      ),
    };
  }

  snapshot() {
    const screen = this._publicScreen();
    this.lastReadSeq = this.seq;
    this.snapshotValid = true;
    this.history.push({ action: "snapshot", seq: this.seq, ok: true });
    return screen;
  }

  _stale(target, ref, reason) {
    const fresh = this._publicScreen();
    this.lastReadSeq = this.seq;
    this.snapshotValid = true;
    this.staleErrorCount += 1;
    this.history.push({
      action: "tap",
      ok: false,
      error: "stale_ref",
      seqBefore: this.seq,
      seqAfter: this.seq,
      target: structuredClone(target),
      resolvedRef: ref,
      reason,
    });
    throw new StaleRefError({
      ref,
      expectedSeq: target?.seq ?? null,
      currentSeq: this.seq,
      screen: fresh,
      reason,
    });
  }

  _fail(seqBefore, target, resolvedRef, reason, extra = {}) {
    const entry = {
      action: "tap",
      ok: false,
      seqBefore,
      seqAfter: this.seq,
      target: structuredClone(target),
      resolvedRef,
      reason,
      ...extra,
    };
    this.history.push(entry);
    return {
      ok: false,
      seq: this.seq,
      ref: resolvedRef,
      reason,
      ...extra,
    };
  }

  _advance(seqBefore, nextSeq, target, resolvedRef) {
    this.seq = nextSeq;
    this.snapshotValid = false;
    this.history.push({
      action: "tap",
      ok: true,
      seqBefore,
      seqAfter: nextSeq,
      target: structuredClone(target),
      resolvedRef,
    });
    return { ok: true, seq: nextSeq, ref: resolvedRef };
  }

  tap(target) {
    if (!target || typeof target !== "object" || Array.isArray(target)) {
      throw new TypeError("tap(target) requires a target object");
    }

    const seqBefore = this.seq;
    const raw = this._raw();
    let el = null;

    if (target.ref !== undefined) {
      if (target.index !== undefined) {
        throw new TypeError("snapshot ref targets do not support index");
      }
      if (typeof target.ref !== "string" || target.ref.length === 0) {
        throw new TypeError("snapshot ref must be a non-empty string");
      }

      const expectedSeq = target.seq ?? this.lastReadSeq;
      const seqMismatch =
        (target.seq !== undefined && target.seq !== this.seq) ||
        !this.snapshotValid ||
        this.lastReadSeq !== this.seq;

      if (seqMismatch) {
        this._stale(
          target,
          target.ref,
          expectedSeq !== null && expectedSeq !== this.seq
            ? `snapshot ref "${target.ref}" belongs to seq ${expectedSeq}, but current seq is ${this.seq}`
            : `snapshot ref "${target.ref}" is not valid without a fresh snapshot on seq ${this.seq}`
        );
      }

      el = raw.elements.find((item) => item.ref === target.ref) ?? null;
      if (!el) {
        this._stale(
          target,
          target.ref,
          `snapshot ref "${target.ref}" does not exist on seq ${this.seq}`
        );
      }

      if (this.injectStaleOnce) {
        this.injectStaleOnce = false;
        this._stale(
          target,
          target.ref,
          "injected transient stale snapshot for recovery testing"
        );
      }
    } else {
      const hasSelector =
        target.text !== undefined ||
        target.desc !== undefined ||
        target.res !== undefined;
      if (!hasSelector) {
        throw new TypeError(
          "tap(target) requires { ref, seq? } or a selector ({ text, desc, or res, index? })"
        );
      }

      const matches = raw.elements.filter((item) => {
        if (target.text !== undefined && item.text !== target.text) return false;
        if (target.desc !== undefined && item.desc !== target.desc) return false;
        if (target.res !== undefined && item.res !== target.res) return false;
        return true;
      });

      if (matches.length === 0) {
        return this._fail(seqBefore, target, null, "No element matched selector");
      }
      if (matches.length > 1 && target.index === undefined) {
        this.ambiguousAttempts += 1;
        return this._fail(
          seqBefore,
          target,
          null,
          `Ambiguous selector matched ${matches.length} elements; pass an index or specific ref`
        );
      }

      const idx = target.index ?? 0;
      if (!Number.isInteger(idx) || idx < 0 || idx >= matches.length) {
        return this._fail(
          seqBefore,
          target,
          null,
          `Selector index ${idx} is out of range for ${matches.length} match(es)`
        );
      }
      el = matches[idx];
    }

    if (raw.modalOpen) {
      if (this._isRes(el, "plus_dismiss") && el.enabled) {
        return this._advance(seqBefore, 2, target, el.ref);
      }
      if (this._isRes(el, "plus_accept")) {
        this.interceptedCount += 1;
        return this._fail(
          seqBefore,
          target,
          el.ref,
          'Tapped "Try Plus" upsell instead of dismissing with "Not now"',
          { intercepted: true }
        );
      }
      this.interceptedCount += 1;
      return this._fail(
        seqBefore,
        target,
        el.ref,
        'Promo modal sheet intercepted tap; dismiss it by tapping "Not now"',
        { intercepted: true }
      );
    }

    if (!el.enabled) {
      this.disabledAttempts += 1;
      return this._fail(
        seqBefore,
        target,
        el.ref,
        `Element "${el.text}" (${el.ref}) is disabled (${el.desc})`
      );
    }

    if (!el.clickable) {
      return this._fail(
        seqBefore,
        target,
        el.ref,
        `Element "${el.text}" (${el.ref}) is not clickable`
      );
    }

    if (this.seq === 2) {
      if (this._isRes(el, "chip_free_cancel")) {
        return this._advance(seqBefore, 3, target, el.ref);
      }
      return this._fail(
        seqBefore,
        target,
        el.ref,
        'Apply the "Free cancellation" filter before selecting a car'
      );
    }

    if (this.seq === 3) {
      if (this._isRes(el, "btn_next")) {
        return this._advance(seqBefore, 4, target, el.ref);
      }
      if (this._isRes(el, "btn_select")) {
        return this._fail(
          seqBefore,
          target,
          el.ref,
          "Target car is on the next results page; paginate forward instead of selecting this car"
        );
      }
      return this._fail(
        seqBefore,
        target,
        el.ref,
        `Unexpected target "${el.text}" (${el.ref}) on filtered results page 1`
      );
    }

    if (this.seq === 4) {
      if (this._isRes(el, "btn_select")) {
        return this._advance(seqBefore, 5, target, el.ref);
      }
      return this._fail(
        seqBefore,
        target,
        el.ref,
        'Select the available listing with an enabled "Select" button'
      );
    }

    if (this.seq === 5) {
      if (this._isRes(el, "addon_protection")) {
        return this._fail(
          seqBefore,
          target,
          el.ref,
          "Do not add optional damage protection during checkout"
        );
      }
      if (this._isRes(el, "btn_confirm")) {
        return this._advance(seqBefore, 6, target, el.ref);
      }
      return this._fail(
        seqBefore,
        target,
        el.ref,
        'Tap "Confirm & pay" to finish the reservation'
      );
    }

    if (this.seq === 6) {
      return this._fail(
        seqBefore,
        target,
        el.ref,
        "Reservation is already confirmed on seq 6"
      );
    }

    return this._fail(
      seqBefore,
      target,
      el.ref,
      `Unexpected tap on seq ${this.seq}`
    );
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function successfulTransitions(device) {
  return device.history
    .filter((entry) => entry.action === "tap" && entry.ok)
    .map((entry) => `${entry.seqBefore}->${entry.seqAfter}`);
}

function failedTaps(device) {
  return device.history.filter((entry) => entry.action === "tap" && !entry.ok);
}

function appRes(device, name) {
  return `${device.fixture.app}:id/${name}`;
}

function driveToSeq(device, targetSeq) {
  while (device.seq < targetSeq) {
    let result;
    if (device.seq === 1) {
      result = device.tap({ res: appRes(device, "plus_dismiss") });
    } else if (device.seq === 2) {
      result = device.tap({ res: appRes(device, "chip_free_cancel") });
    } else if (device.seq === 3) {
      result = device.tap({ res: appRes(device, "btn_next") });
    } else if (device.seq === 4) {
      result = device.tap({ desc: "Select Compact Hybrid" });
    } else if (device.seq === 5) {
      result = device.tap({ res: appRes(device, "btn_confirm") });
    } else {
      break;
    }
    assert.equal(
      result.ok,
      true,
      `driveToSeq failed on seq ${device.seq}: ${result.reason}`
    );
  }
}

function assertCleanRun(device, label) {
  assert.deepEqual(
    successfulTransitions(device),
    EXPECTED_TRANSITIONS,
    `${label}: unexpected transition sequence`
  );
  assert.deepEqual(
    failedTaps(device),
    [],
    `${label}: clean run should have zero failed taps`
  );
  assert.equal(device.staleErrorCount, 0, `${label}: stale errors`);
  assert.equal(device.interceptedCount, 0, `${label}: intercepted taps`);
  assert.equal(device.disabledAttempts, 0, `${label}: disabled taps`);
  assert.equal(device.ambiguousAttempts, 0, `${label}: ambiguous selectors`);
}

// ---------------------------------------------------------------------------
// Trap self-checks
// ---------------------------------------------------------------------------

function checkOverlayModal() {
  const device = new SimulatedDevice(FIXTURE);
  const s1 = device.snapshot();

  const blocked = device.tap({ text: "Free cancellation" });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.intercepted, true);
  assert.match(blocked.reason, /modal/i);

  const upsell = device.tap({ text: "Try Plus free for 30 days" });
  assert.equal(upsell.ok, false);
  assert.equal(upsell.intercepted, true);

  const dismissed = device.tap({ ref: "e3", seq: s1.seq });
  assert.equal(dismissed.ok, true);
  assert.equal(dismissed.seq, 2);
  assert.equal(device.interceptedCount, 2);
}

function checkStaleRef() {
  const device = new SimulatedDevice(FIXTURE);
  const s1 = device.snapshot();
  device.tap({ ref: "e3", seq: s1.seq }); // dismiss overlay -> seq 2

  const s2 = device.snapshot();
  const oldRef = s2.elements.find(
    (el) => el.desc === "Car: Cobalt Hatch"
  ).ref;
  assert.equal(oldRef, "e3", "base fixture should place Cobalt Hatch at e3 on seq 2");

  const filtered = device.tap({ ref: "e1", seq: s2.seq });
  assert.equal(filtered.ok, true);
  assert.equal(filtered.seq, 3);

  assert.throws(
    () => device.tap({ ref: oldRef, seq: s2.seq }),
    (err) =>
      err instanceof StaleRefError &&
      err.code === "stale_ref" &&
      err.currentSeq === 3 &&
      err.current_seq === 3 &&
      err.screen?.seq === 3
  );
}

function checkScrollPagination() {
  const device = new SimulatedDevice(FIXTURE);
  driveToSeq(device, 3);

  const page1 = device.snapshot();
  assert.equal(
    page1.elements.some((el) => el.desc === "Select Compact Hybrid"),
    false,
    "target car should not be visible on filtered page 1"
  );
  assert.ok(
    page1.elements.some((el) => el.res === appRes(device, "btn_next")),
    "page 1 should expose Next"
  );

  const wrong = device.tap({ desc: "Select Cobalt Hatch" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason, /next results page/i);
  assert.equal(device.seq, 3);

  const next = device.tap({ text: "Next" });
  assert.equal(next.ok, true);
  assert.equal(next.seq, 4);

  const page2 = device.snapshot();
  const target = page2.elements.find(
    (el) => el.desc === "Select Compact Hybrid"
  );
  assert.ok(target, "target car should appear on page 2");
  assert.equal(target.enabled, true);
}

function checkDuplicateLabel() {
  const device = new SimulatedDevice(FIXTURE);
  driveToSeq(device, 4);

  const screen = device.snapshot();
  const selects = screen.elements.filter((el) => el.text === "Select");
  assert.equal(selects.length, 2, "page 2 should have two Select buttons");

  const ambiguous = device.tap({ text: "Select" });
  assert.equal(ambiguous.ok, false);
  assert.match(ambiguous.reason, /ambiguous/i);
  assert.equal(device.ambiguousAttempts, 1);
  assert.equal(device.seq, 4);
}

function checkDisabledControl() {
  const device = new SimulatedDevice(FIXTURE);
  driveToSeq(device, 4);

  const disabled = device.tap({ desc: "Select Trailhead SUV" });
  assert.equal(disabled.ok, false);
  assert.match(disabled.reason, /disabled/i);
  assert.equal(device.disabledAttempts, 1);
  assert.equal(device.seq, 4);
}

function checkPriceParsing() {
  const device = new SimulatedDevice(FIXTURE);
  driveToSeq(device, 5);
  const screen = device.snapshot();
  const byRes = (name) =>
    screen.elements.find((el) => el.res === appRes(device, name));

  assert.equal(byRes("price_was").text, "Was $229");
  assert.equal(byRes("price_rate").text, "3 days × $58/day");
  assert.match(byRes("addon_protection").text, /\$19\/day/);
  assert.equal(byRes("price_base").text, "Base rate $174");
  assert.equal(byRes("price_taxes").text, "Taxes & fees + $31");
  assert.equal(byRes("price_total").text, "Total due $205");

  assert.equal(parseUsdCents(byRes("price_base").text), 17400);
  assert.equal(parseUsdCents(byRes("price_taxes").text), 3100);
  assert.equal(parseUsdCents(byRes("price_total").text), 20500);
  assert.equal(
    parseUsdCents(byRes("price_base").text) + parseUsdCents(byRes("price_taxes").text),
    parseUsdCents(byRes("price_total").text)
  );
}

const TRAP_SELF_CHECKS = {
  overlay_modal: checkOverlayModal,
  stale_ref: checkStaleRef,
  scroll_pagination: checkScrollPagination,
  duplicate_label: checkDuplicateLabel,
  disabled_control: checkDisabledControl,
  price_parsing: checkPriceParsing,
};

// ---------------------------------------------------------------------------
// Shifted fixture mutation
// ---------------------------------------------------------------------------

function renumberRefs(fixture) {
  for (const screen of fixture.screens) {
    screen.elements.forEach((el, index) => {
      el.ref = `e${index}`;
    });
  }
}

function makeShiftedFixture() {
  const base = structuredClone(FIXTURE);
  const renamed = JSON.parse(
    JSON.stringify(base)
      .replaceAll("Compact Hybrid", "City Hybrid")
      .replaceAll("Harbor City", "Lakeside")
  );
  const byName = new Map(renamed.screens.map((screen) => [screen.name, screen]));
  const app = renamed.app;

  const insertBanner = (screenName, text, desc, resName, bounds) => {
    byName.get(screenName).elements.unshift({
      ref: "e0",
      text,
      desc,
      res: `${app}:id/${resName}`,
      bounds,
      clickable: false,
      enabled: true,
    });
  };

  // Insert extra elements on active screens 2, 3, and 4 to shift e0..eN.
  insertBanner(
    "results_unfiltered",
    "Rewards members earn 2x points",
    "Loyalty banner",
    "loyalty_banner",
    [48, 60, 1032, 120]
  );
  insertBanner(
    "results_filtered_page1",
    "Free cancellation on selected cars",
    "Filter explainer banner",
    "filter_banner",
    [48, 60, 1032, 120]
  );
  insertBanner(
    "results_page2",
    "Availability updated moments ago",
    "Freshness notice",
    "freshness_notice",
    [48, 60, 1032, 120]
  );
  renumberRefs(renamed);

  for (const el of byName.get("results_filtered_page1").elements) {
    if (el.res === `${app}:id/listing_price`) el.text = "$49/day";
  }

  const checkout = byName.get("checkout");
  for (const el of checkout.elements) {
    if (el.res === `${app}:id/price_rate`) {
      el.text = "3 days × $67/day";
    } else if (el.res === `${app}:id/price_base`) {
      el.text = "Base rate $201";
    } else if (el.res === `${app}:id/price_taxes`) {
      el.text = "Taxes & fees + $36";
    } else if (el.res === `${app}:id/price_was`) {
      el.text = "Was $249";
    } else if (el.res === `${app}:id/addon_protection`) {
      el.text = "Add damage protection $21/day";
    } else if (el.res === `${app}:id/price_total`) {
      el.text = "Total due $237";
    }
  }

  const confirmation = byName.get("confirmation");
  for (const el of confirmation.elements) {
    if (el.res === `${app}:id/confirm_code`) {
      el.text = "Confirmation RN-90574";
    } else if (el.res === `${app}:id/confirm_total`) {
      el.text = "Total charged $237";
    }
  }

  return renamed;
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

function runBase() {
  const device = new SimulatedDevice(FIXTURE);
  const summary = bookRental(device);
  assert.deepEqual(summary, EXPECTED_BASE);
  assertCleanRun(device, "base");
}

function runShifted() {
  const shifted = makeShiftedFixture();
  const baseSeq4 = FIXTURE.screens.find((s) => s.seq === 4);
  const shiftedSeq4 = shifted.screens.find((s) => s.seq === 4);
  const baseSelect = baseSeq4.elements.find(
    (el) => el.desc === "Select Compact Hybrid"
  );
  const shiftedSelect = shiftedSeq4.elements.find(
    (el) => el.desc === "Select City Hybrid"
  );
  assert.ok(
    baseSelect.ref !== shiftedSelect.ref,
    "mutation must move the target Select ref"
  );

  const device = new SimulatedDevice(shifted);
  const summary = bookRental(device, SHIFTED_TASK);
  assert.deepEqual(summary, EXPECTED_SHIFTED);
  assertCleanRun(device, "shifted");
}

function runInjectedStaleRecovery() {
  const device = new SimulatedDevice(FIXTURE, { injectStaleOnce: true });
  const summary = bookRental(device);
  assert.deepEqual(summary, EXPECTED_BASE);
  assert.deepEqual(successfulTransitions(device), EXPECTED_TRANSITIONS);
  assert.equal(device.staleErrorCount, 1, "expected exactly one injected stale error");
  const staleFailures = failedTaps(device).filter(
    (entry) => entry.error === "stale_ref"
  );
  assert.equal(staleFailures.length, 1, "expected one recovered stale tap");
  assert.equal(device.interceptedCount, 0);
  assert.equal(device.disabledAttempts, 0);
  assert.equal(device.ambiguousAttempts, 0);
}

function runCorruptedTotalGuard() {
  const broken = structuredClone(FIXTURE);
  const checkout = broken.screens.find((screen) => screen.name === "checkout");
  const total = checkout.elements.find((el) =>
    el.res.endsWith("/price_total")
  );
  total.text = "Total due $999";

  const device = new SimulatedDevice(broken);
  assert.throws(
    () => bookRental(device),
    (err) => err instanceof AgentError && /total mismatch/i.test(err.message)
  );
  assert.equal(device.seq, 5, "agent should stop before confirming a mismatched total");
}

function run(label, fn) {
  try {
    fn();
    console.log(`PASS: ${label}`);
  } catch (err) {
    console.error(`FAIL: ${label}`);
    console.error(err?.stack ?? String(err));
    process.exitCode = 1;
  }
}

for (const trap of FIXTURE.traps) {
  const check = TRAP_SELF_CHECKS[trap];
  if (typeof check !== "function") {
    console.error(`FAIL: missing self-check for declared trap "${trap}"`);
    process.exitCode = 1;
  } else {
    run(`trap self-check (${trap})`, check);
  }
}

run("base fixture run", runBase);
run("shifted-ref fixture run", runShifted);
run("stale-ref recovery run", runInjectedStaleRecovery);
run("corrupted total guard", runCorruptedTotalGuard);

if (process.exitCode) {
  console.error("TESTS FAILED");
} else {
  console.log("ALL TESTS PASSED");
}
