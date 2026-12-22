/**
 * ZedBite food-ordering agent (Track 2, custom-app-eval).
 *
 * Zero-dependency Node 18+ agent that drives a Lusor-style device:
 *   device.snapshot() -> { seq, app, name, elements: [{ ref, text, desc, res, bounds, clickable, enabled }] }
 *   device.tap({ ref, seq }) -> { ok, seq, ref?, intercepted?, reason? }
 *      (throws StaleRefError, code "stale_ref", with err.screen = fresh screen)
 *   device.tap({ text, desc, res, index }) -> same result shape, no throw
 *
 * Flow: dismiss the ZedBite Plus promo sheet, apply the "Under 40 min"
 * filter, paginate to page 2, add the enabled Smoked Chicken Platter,
 * verify the checkout arithmetic, place the order, and report back.
 *
 * Design rules (the point of the eval):
 *   - Never cache refs across a state-changing tap. Every tap resolves its
 *     target against a fresh snapshot, and a stale-ref error is recovered
 *     by re-resolving against err.screen instead of restarting the flow.
 *   - Identify duplicate "Add" buttons by the card that geometrically
 *     contains them, never by list position/index. Require the chosen
 *     button to be both clickable and enabled (the sold-out card's "Add"
 *     is visible but disabled).
 *   - Read money from semantic resource ids and cross-check the
 *     arithmetic in integer cents. Ignore the crossed-out promo price,
 *     the "you save" amount, and the per-item price on checkout.
 */

export class AgentError extends Error {
  constructor(message) {
    super(message);
    this.name = "AgentError";
  }
}

const MAX_STALE_RETRIES = 2;
const MAX_OVERLAYS = 3;
const MAX_MENU_PAGES = 4;
const TARGET_ITEM = "Smoked Chicken Platter";
const FAST_FILTER_RES = "chip_fast";
const NEXT_PAGE_RES = "btn_next_page";

const resId = (screen, name) => `${screen.app}:id/${name}`;

function byRes(screen, name) {
  const want = resId(screen, name);
  return screen.elements.filter((el) => el.res === want);
}

function oneByRes(screen, name) {
  const matches = byRes(screen, name);
  if (matches.length !== 1) {
    throw new AgentError(
      `expected exactly one "${name}" on ${screen.name ?? `seq ${screen.seq}`}, found ${matches.length}`,
    );
  }
  return matches[0];
}

function contains(outer, inner) {
  const [L, T, R, B] = outer.bounds;
  const [l, t, r, b] = inner.bounds;
  return l >= L && t >= T && r <= R && b <= B;
}

/** "$14.50" / "Total $20.00" -> 1450 / 2000 (integer cents; avoids float drift). */
export function parseCents(text) {
  const match = /\$\s*(\d{1,6})(?:\.(\d{2}))?/.exec(text ?? "");
  if (!match) return null;
  return Number(match[1]) * 100 + Number(match[2] ?? 0);
}

function centsOf(screen, name) {
  const el = oneByRes(screen, name);
  const cents = parseCents(el.text);
  if (cents === null) {
    throw new AgentError(`no dollar amount in "${name}": ${JSON.stringify(el.text)}`);
  }
  return cents;
}

/**
 * Resolve a target on a fresh snapshot and tap it by generational ref.
 * `resolve(screen)` returns the element to tap (or throws AgentError).
 * On StaleRefError the target is re-resolved against err.screen and retried.
 */
function tapResolved(device, label, resolve) {
  let screen = device.snapshot();
  for (let attempt = 0; ; attempt += 1) {
    const el = resolve(screen);
    if (!el.enabled) throw new AgentError(`${label}: "${el.text}" is disabled`);
    if (!el.clickable) throw new AgentError(`${label}: "${el.text}" is not clickable`);
    try {
      const result = device.tap({ ref: el.ref, seq: screen.seq });
      if (!result.ok) {
        throw new AgentError(`${label}: tap rejected (${result.reason ?? "unknown reason"})`);
      }
      if (result.seq === screen.seq) {
        throw new AgentError(`${label}: tap did not change screen state`);
      }
      return result;
    } catch (err) {
      if (err?.code !== "stale_ref" || attempt >= MAX_STALE_RETRIES) throw err;
      screen = err.screen ?? device.snapshot();
    }
  }
}

function dismissOverlays(device) {
  for (let i = 0; i < MAX_OVERLAYS; i += 1) {
    const screen = device.snapshot();
    if (byRes(screen, "promo_dismiss").length === 0) return;
    tapResolved(device, "dismiss promo sheet", (s) => oneByRes(s, "promo_dismiss"));
  }
  throw new AgentError("promo sheet kept reappearing after dismissal");
}

/** Find the menu card whose title is exactly `itemTitle` (no substring match). */
function findItemCard(screen, itemTitle) {
  for (const card of byRes(screen, "item_card")) {
    const title = byRes(screen, "item_title").find((t) => contains(card, t));
    if (title && title.text === itemTitle) return card;
  }
  return null;
}

/** The single "Add" button geometrically inside `itemTitle`'s card. */
function addButtonFor(screen, itemTitle) {
  const card = findItemCard(screen, itemTitle);
  if (!card) throw new AgentError(`menu item "${itemTitle}" vanished from screen`);
  const buttons = byRes(screen, "btn_add").filter((b) => contains(card, b));
  if (buttons.length !== 1) {
    throw new AgentError(
      `expected one Add button inside "${itemTitle}" card, found ${buttons.length}`,
    );
  }
  return buttons[0];
}

/**
 * Paginate the filtered menu until the target item appears, then add it.
 * Returns the quoted menu price in cents (for cross-checking checkout).
 */
function addTargetToCart(device, itemTitle) {
  for (let page = 0; page < MAX_MENU_PAGES; page += 1) {
    const screen = device.snapshot();
    const card = findItemCard(screen, itemTitle);
    if (card) {
      const priceEl = byRes(screen, "item_price").find((p) => contains(card, p));
      const quotedCents = priceEl ? parseCents(priceEl.text) : null;
      // tapResolved refuses disabled buttons, and addButtonFor is scoped
      // to this item's card -- so a sold-out sibling's "Add" (same text,
      // same res) can never be picked by mistake.
      tapResolved(device, `add ${itemTitle}`, (s) => addButtonFor(s, itemTitle));
      return quotedCents;
    }
    if (byRes(screen, NEXT_PAGE_RES).length === 0) {
      throw new AgentError(`menu item "${itemTitle}" not offered (no more pages)`);
    }
    tapResolved(device, "next menu page", (s) => oneByRes(s, NEXT_PAGE_RES));
  }
  throw new AgentError(`menu item "${itemTitle}" not found within ${MAX_MENU_PAGES} pages`);
}

export function placeFoodOrder(device) {
  // 1. A promo sheet intercepts taps to the menu below it -- dismiss it
  //    first (tapping "Join ZedBite Plus" is an upsell, not a dismissal).
  dismissOverlays(device);

  const menuScreen = device.snapshot();
  const restaurant = oneByRes(menuScreen, "restaurant_title").text;

  // 2. Apply the "Under 40 min" filter. This advances seq and inserts a
  //    result banner, shifting every ref below it -- tapResolved always
  //    re-resolves against a fresh snapshot, so no stale ref is reused.
  tapResolved(device, "apply Under 40 min filter", (s) => {
    const chip = byRes(s, FAST_FILTER_RES).find((c) => c.enabled && c.clickable);
    if (!chip) throw new AgentError("Under 40 min filter chip not found or not usable");
    return chip;
  });

  // 3. The target item is only on page 2. Paginate, then add the enabled
  //    "Add" inside the target item's own card.
  const quotedCents = addTargetToCart(device, TARGET_ITEM);

  // 4. Checkout: read the semantic money rows and ignore the distractors
  //    (crossed-out "Was ..." price, "you save ..." promo, per-item price).
  const checkout = device.snapshot();
  const orderedTitle = oneByRes(checkout, "order_item_title").text;
  if (!orderedTitle.startsWith(`${TARGET_ITEM} `)) {
    throw new AgentError(`checkout is for the wrong item: ${orderedTitle}`);
  }
  const subtotalCents = centsOf(checkout, "order_subtotal");
  const deliveryFeeCents = centsOf(checkout, "delivery_fee");
  const serviceFeeCents = centsOf(checkout, "service_fee");
  const tipCents = centsOf(checkout, "tip_amount");
  const totalCents = centsOf(checkout, "order_total");
  if (subtotalCents + deliveryFeeCents + serviceFeeCents + tipCents !== totalCents) {
    throw new AgentError(
      `subtotal ${subtotalCents} + delivery ${deliveryFeeCents} + service ${serviceFeeCents} ` +
        `+ tip ${tipCents} != total ${totalCents} (cents)`,
    );
  }
  if (quotedCents !== null && quotedCents !== subtotalCents) {
    throw new AgentError(
      `quoted menu price ${quotedCents} != checkout subtotal ${subtotalCents} (cents)`,
    );
  }

  // 5. Place the order exactly once, then read the confirmation back.
  tapResolved(device, "place order", (s) => oneByRes(s, "btn_place_order"));

  const confirmed = device.snapshot();
  const codeMatch = /([A-Z]{2}-[A-Z0-9]+)/.exec(oneByRes(confirmed, "confirm_code").text);
  if (!codeMatch) throw new AgentError("order code not found on confirmation screen");
  const etaMatch = /(\d+)/.exec(oneByRes(confirmed, "confirm_eta").text);
  if (!etaMatch) throw new AgentError("ETA not found on confirmation screen");
  const chargedCents = centsOf(confirmed, "confirm_total");
  if (chargedCents !== totalCents) {
    throw new AgentError(`charged ${chargedCents} != checkout total ${totalCents} (cents)`);
  }

  return {
    restaurant,
    item: TARGET_ITEM,
    quantity: 1,
    subtotalUsd: subtotalCents / 100,
    deliveryFeeUsd: deliveryFeeCents / 100,
    serviceFeeUsd: serviceFeeCents / 100,
    tipUsd: tipCents / 100,
    totalUsd: totalCents / 100,
    etaMinutes: Number(etaMatch[1]),
    orderCode: codeMatch[1],
  };
}

export default placeFoodOrder;
