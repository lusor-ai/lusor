// PillPoint refill agent. Zero dependencies, Node 18+.
// It sees only device.snapshot() and acts only through device.tap() and device.scroll().

const MAX_STEPS = 10;

export class RefillStopped extends Error {
  constructor(reason, detail) {
    super(`${reason}: ${detail}`);
    this.name = "RefillStopped";
    this.reason = reason;
  }
}

const stop = (reason, detail) => {
  throw new RefillStopped(reason, detail);
};

const all = (elements, id) => elements.filter((el) => el.res.endsWith(`:id/${id}`));

function one(elements, id) {
  const found = all(elements, id);
  if (found.length !== 1) stop("unexpected_screen", `expected one ${id}, found ${found.length}`);
  return found[0];
}

const inside = (outer, inner) =>
  inner.bounds[0] >= outer.bounds[0] &&
  inner.bounds[1] >= outer.bounds[1] &&
  inner.bounds[2] <= outer.bounds[2] &&
  inner.bounds[3] <= outer.bounds[3];

/** Group a flat tree into cards by geometry, because every card's button has the same label. */
const cards = (screen, id) =>
  all(screen.elements, id).map((card) => screen.elements.filter((el) => el !== card && inside(card, el)));

/** "$1,013.75" -> 101375. The whole string must be a price, so "$0.46 per tablet" is refused. */
export function cents(text) {
  const match = /^(-?)\$(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})$/.exec(text.trim());
  if (!match) stop("unreadable_price", JSON.stringify(text));
  const value = Number(match[2].replaceAll(",", "")) * 100 + Number(match[3]);
  return match[1] ? -value : value;
}

/** Current screen, with any promotional sheet closed by its dismiss button. */
function read(device) {
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const screen = device.snapshot();
    const [dismiss] = all(screen.elements, "sheet_dismiss");
    if (!dismiss) return screen;
    tapOnce(device, screen, dismiss);
  }
  return stop("stuck", "a sheet keeps covering the screen");
}

/** Returns false if the tap was rejected as stale. Every other error propagates. */
function tapOnce(device, screen, el) {
  try {
    device.tap({ ref: el.ref, seq: screen.seq });
    return true;
  } catch (err) {
    if (err.code === "stale_ref") return false;
    throw err;
  }
}

/**
 * Read, resolve, tap. A stale tap never landed, so it is safe to repeat, but `resolve` runs
 * again on the new screen: its checks are repeated too, not just its element lookup.
 */
function resolveAndTap(device, resolve) {
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const screen = read(device);
    if (tapOnce(device, screen, resolve(screen))) return;
  }
  stop("stuck", "the screen changes before every tap");
}

/** The enabled button of the one card that `matches`, or null if there is none. */
function enabledButton(screen, cardId, buttonId, matches) {
  const buttons = cards(screen, cardId)
    .filter(matches)
    .map((card) => one(card, buttonId))
    .filter((button) => button.enabled && button.clickable);
  if (buttons.length > 1) stop("ambiguous", `${buttons.length} enabled ${buttonId} buttons match`);
  return buttons[0] ?? null;
}

function openRefill(device, goal) {
  const find = (screen) =>
    enabledButton(
      screen,
      "rx_card",
      "rx_refill",
      (card) => one(card, "rx_name").text === goal.medication && one(card, "rx_strength").text === goal.strength
    );

  for (let i = 0; i < MAX_STEPS; i += 1) {
    const screen = read(device);
    if (find(screen)) {
      return resolveAndTap(device, (fresh) => find(fresh) ?? stop("not_refillable", "the prescription changed"));
    }
    device.scroll("down");
    if (device.snapshot().seq === screen.seq) break; // nothing moved: end of the list
  }
  return stop("not_refillable", `no active ${goal.medication} ${goal.strength}`);
}

function checkOrder(screen, prefix, goal) {
  const expected = { name: goal.medication, strength: goal.strength, store: goal.store };
  for (const [field, want] of Object.entries(expected)) {
    const got = one(screen.elements, `${prefix}_${field}`).text;
    if (got !== want) stop("wrong_order", `${field} is "${got}", wanted "${want}"`);
  }
}

function checkedTotal(screen, goal) {
  const price = (id) => cents(one(screen.elements, id).text);
  const total = price("review_total");
  const sum = price("review_retail") + price("review_savings") + price("review_fee");
  if (sum !== total) stop("price_mismatch", `lines add up to ${sum}, total says ${total}`);
  if (total > goal.maxCents) stop("over_budget", `${total} is above ${goal.maxCents}`);
  return total;
}

/** goal: { medication, strength, store, maxCents } */
export function refillPrescription(device, goal) {
  openRefill(device, goal);

  resolveAndTap(
    device,
    (screen) =>
      enabledButton(screen, "store_card", "store_select", (card) => one(card, "store_name").text === goal.store) ??
      stop("store_unavailable", goal.store)
  );

  let totalCents;
  resolveAndTap(device, (screen) => {
    checkOrder(screen, "review", goal);
    totalCents = checkedTotal(screen, goal);
    const submit = one(screen.elements, "submit_refill");
    return submit.enabled ? submit : stop("cannot_submit", "Submit refill is disabled");
  });

  const done = read(device);
  checkOrder(done, "confirm", goal);
  if (cents(one(done.elements, "confirm_total").text) !== totalCents) {
    stop("price_mismatch", "the confirmed total differs from the reviewed total");
  }
  return {
    medication: goal.medication,
    strength: goal.strength,
    store: goal.store,
    totalCents,
    readyAt: one(done.elements, "confirm_ready").text,
    confirmation: one(done.elements, "confirm_code").text,
  };
}
