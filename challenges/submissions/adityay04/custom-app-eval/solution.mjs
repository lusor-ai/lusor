/**
 * RoadNest car-rental agent (Track 2, custom-app-eval).
 *
 * Zero-dependency Node 18+ agent for a Lusor-style simulated device:
 *   device.snapshot() -> { seq, name, app, width, height, elements }
 *   device.tap(target) -> { ok, seq, ref?, intercepted?, reason? }
 *   stale snapshot refs throw an error with code === "stale_ref" and err.screen.
 *
 * Strategy:
 *   - Dismiss the RoadNest Plus overlay before touching underlying controls.
 *   - Never reuse an eN ref across a state-changing tap: resolve against a
 *     fresh snapshot, and recover from StaleRefError using err.screen.
 *   - Apply the Free cancellation filter, then paginate until the requested car
 *     has an enabled Select control. Duplicate "Select" buttons are matched by
 *     their row accessibility description, never by list index.
 *   - Read base rate, taxes, and total from semantic price elements, verify the
 *     arithmetic, and cross-check the charged total on the confirmation screen.
 */

export class AgentError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgentError";
  }
}

export const DEFAULT_TASK = Object.freeze({
  location: "Harbor City",
  days: 3,
  filter: "Free cancellation",
  targetCar: "Compact Hybrid",
});

const MAX_OVERLAYS = 3;
const MAX_PAGES = 6;
const MAX_STALE_RETRIES = 2;

function norm(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function resFor(screen, name) {
  return `${screen.app}:id/${name}`;
}

function isRes(el, screen, name) {
  return el.res === resFor(screen, name);
}

function allByRes(screen, name) {
  return screen.elements.filter((el) => isRes(el, screen, name));
}

function oneByRes(screen, name) {
  const matches = allByRes(screen, name);
  if (matches.length !== 1) {
    throw new AgentError(
      `expected exactly one "${name}" on seq ${screen.seq}, found ${matches.length}`
    );
  }
  return matches[0];
}

/** "$1,234.50" / "Taxes & fees + $31" -> integer cents (avoids float drift). */
export function parseUsdCents(text) {
  const cleaned = String(text ?? "").replace(/,/g, "");
  const match = /\$\s*(\d{1,9})(?:\.(\d{1,2}))?/.exec(cleaned);
  if (!match) return null;
  const fractional = (match[2] ?? "").padEnd(2, "0");
  return Number(match[1]) * 100 + Number(fractional || "0");
}

function centsToUsd(cents) {
  return Math.round(cents) / 100;
}

/**
 * Resolve a target against a fresh snapshot and tap it by generational ref.
 * On StaleRefError, re-resolve against err.screen and retry without restarting.
 */
function tapResolved(device, label, resolve) {
  let screen = device.snapshot();

  for (let attempt = 0; attempt <= MAX_STALE_RETRIES; attempt += 1) {
    const el = resolve(screen);
    if (!el) {
      throw new AgentError(`${label}: target not found on seq ${screen.seq}`);
    }
    if (!el.clickable) {
      throw new AgentError(`${label}: "${el.text}" (${el.ref}) is not clickable`);
    }
    if (!el.enabled) {
      throw new AgentError(
        `${label}: "${el.text}" (${el.ref}) is disabled (${el.desc})`
      );
    }

    try {
      const result = device.tap({ ref: el.ref, seq: screen.seq });
      if (!result || result.ok !== true) {
        const reason = result?.reason ?? "unknown rejection";
        throw new AgentError(`${label}: tap rejected (${reason})`);
      }
      if (result.seq === screen.seq) {
        throw new AgentError(
          `${label}: tap did not advance screen state (still seq ${screen.seq})`
        );
      }
      return result;
    } catch (err) {
      if (err && err.code === "stale_ref" && attempt < MAX_STALE_RETRIES) {
        screen = err.screen ?? device.snapshot();
        continue;
      }
      throw err;
    }
  }

  throw new AgentError(`${label}: stale-ref retries exhausted`);
}

function overlayDismissButton(screen) {
  return (
    screen.elements.find(
      (el) => isRes(el, screen, "plus_dismiss") && el.clickable && el.enabled
    ) ?? null
  );
}

function filterChip(screen, filterText) {
  const want = norm(filterText);
  return (
    allByRes(screen, "chip_free_cancel").find(
      (el) => norm(el.text).includes(want) || norm(el.desc).includes(want)
    ) ?? null
  );
}

function isFilterActive(screen, filterText) {
  const chip = filterChip(screen, filterText);
  if (!chip) return false;
  return (
    norm(chip.text).includes("(active)") || norm(chip.desc).includes("active filter")
  );
}

function selectForCar(screen, carName) {
  const wantDesc = `select ${norm(carName)}`;
  return (
    allByRes(screen, "btn_select").find((el) => norm(el.desc) === wantDesc) ?? null
  );
}

function nextPageButton(screen) {
  return (
    screen.elements.find(
      (el) => isRes(el, screen, "btn_next") && el.clickable && el.enabled
    ) ?? null
  );
}

function confirmButton(screen) {
  return (
    screen.elements.find(
      (el) => isRes(el, screen, "btn_confirm") && el.clickable && el.enabled
    ) ?? null
  );
}

export function bookRental(device, taskInput = {}) {
  if (!device || typeof device.snapshot !== "function" || typeof device.tap !== "function") {
    throw new TypeError("bookRental(device) requires a device with snapshot() and tap()");
  }

  const task = { ...DEFAULT_TASK, ...taskInput };

  // 1. Dismiss any promotional overlay before touching underlying controls.
  let screen = device.snapshot();
  for (let i = 0; i < MAX_OVERLAYS; i += 1) {
    if (!overlayDismissButton(screen)) break;
    tapResolved(device, "dismiss RoadNest Plus sheet", overlayDismissButton);
    screen = device.snapshot();
  }

  // 2. Apply the requested filter (skip if it is already active).
  screen = device.snapshot();
  if (!filterChip(screen, task.filter)) {
    throw new AgentError(
      `filter "${task.filter}" is not available on seq ${screen.seq}`
    );
  }
  if (!isFilterActive(screen, task.filter)) {
    tapResolved(device, `apply "${task.filter}" filter`, (fresh) => {
      const chip = filterChip(fresh, task.filter);
      return chip && chip.clickable && chip.enabled ? chip : null;
    });
  }

  // 3. Paginate to the requested car and tap its enabled Select control.
  let selected = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    screen = device.snapshot();
    const target = selectForCar(screen, task.targetCar);

    if (target) {
      if (!target.enabled) {
        throw new AgentError(
          `${task.targetCar} is shown on seq ${screen.seq}, but its Select control is disabled`
        );
      }
      tapResolved(device, `select ${task.targetCar}`, (fresh) =>
        selectForCar(fresh, task.targetCar)
      );
      selected = true;
      break;
    }

    const next = nextPageButton(screen);
    if (!next) {
      throw new AgentError(
        `${task.targetCar} was not found after ${page + 1} results page(s)`
      );
    }
    tapResolved(device, "advance to next results page", nextPageButton);
  }

  if (!selected) {
    throw new AgentError(`pagination limit reached before finding ${task.targetCar}`);
  }

  // 4. Parse checkout from semantic price elements, ignoring promo distractors.
  const checkout = device.snapshot();
  const car = oneByRes(checkout, "checkout_car").text.trim();
  if (norm(car) !== norm(task.targetCar)) {
    throw new AgentError(
      `checkout car "${car}" does not match requested "${task.targetCar}"`
    );
  }

  const tripText = oneByRes(checkout, "checkout_trip").text;
  if (!norm(tripText).includes(norm(task.location))) {
    throw new AgentError(
      `checkout trip "${tripText}" does not include pickup location "${task.location}"`
    );
  }
  const daysMatch = /(\d+)\s+days?/i.exec(tripText);
  const days = daysMatch ? Number(daysMatch[1]) : task.days;
  if (days !== task.days) {
    throw new AgentError(`expected ${task.days} day(s), checkout shows ${days}`);
  }

  const baseCents = parseUsdCents(oneByRes(checkout, "price_base").text);
  const taxCents = parseUsdCents(oneByRes(checkout, "price_taxes").text);
  const totalCents = parseUsdCents(oneByRes(checkout, "price_total").text);
  if (baseCents === null || taxCents === null || totalCents === null) {
    throw new AgentError("could not parse base rate, taxes, or total from checkout");
  }
  if (baseCents + taxCents !== totalCents) {
    throw new AgentError(
      `checkout total mismatch: base ${baseCents} + taxes ${taxCents} != total ${totalCents}`
    );
  }

  // 5. Confirm the reservation.
  tapResolved(device, "confirm reservation", confirmButton);

  // 6. Read and cross-check the confirmation screen.
  const confirmed = device.snapshot();
  const codeText = oneByRes(confirmed, "confirm_code").text;
  const codeMatch = /\b([A-Z]{2,}-\d+)\b/.exec(codeText);
  if (!codeMatch) {
    throw new AgentError(`could not parse confirmation code from "${codeText}"`);
  }

  const chargedCents = parseUsdCents(oneByRes(confirmed, "confirm_total").text);
  if (chargedCents === null) {
    throw new AgentError("could not parse charged total on confirmation screen");
  }
  if (chargedCents !== totalCents) {
    throw new AgentError(
      `confirmation total ${chargedCents} does not match checkout total ${totalCents}`
    );
  }

  return {
    car,
    pickupLocation: task.location,
    days,
    baseRateUsd: centsToUsd(baseCents),
    taxesUsd: centsToUsd(taxCents),
    totalUsd: centsToUsd(totalCents),
    confirmationCode: codeMatch[1],
  };
}
