// StayBook booking agent. Zero dependencies, Node 18+.

const HOTEL = "Harborview Hotel";
const ROOM = "Deluxe King";
const MAX_ATTEMPTS = 3;

const byRes = (screen, id) => screen.elements.filter((el) => el.res === `com.staybook.app:id/${id}`);

function textOf(screen, id) {
  const [el] = byRes(screen, id);
  if (!el) throw new Error(`${id} is missing on screen "${screen.name}"`);
  return el.text;
}

function capture(text, pattern) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`could not read ${pattern} from "${text}"`);
  return match[1];
}

const dollars = (text, pattern) => Number(capture(text, pattern).replaceAll(",", ""));

/**
 * Resolve a target on the current screen and tap it. A stale ref never landed, so it is
 * resolved again on err.screen. A rejected tap ({ ok: false }) is an error, not a success.
 */
function tap(device, label, find) {
  let screen = device.snapshot();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const el = find(screen);
    if (!el) throw new Error(`${label} not found on screen "${screen.name}"`);
    try {
      const result = device.tap({ ref: el.ref, seq: screen.seq });
      if (!result.ok) throw new Error(`tap on ${label} was rejected: ${result.reason}`);
      return;
    } catch (err) {
      if (err.code !== "stale_ref") throw err;
      screen = err.screen;
    }
  }
  throw new Error(`${label} was stale ${MAX_ATTEMPTS} times`);
}

/** The enabled Book button level with the wanted room's title, whatever its list position. */
function findBookButton(screen) {
  const titles = byRes(screen, "room_title").sort((a, b) => a.bounds[1] - b.bounds[1]);
  const index = titles.findIndex((el) => el.text === ROOM);
  if (index === -1) return undefined;
  const top = titles[index].bounds[1];
  const bottom = titles[index + 1]?.bounds[1] ?? Infinity;
  return byRes(screen, "btn_book").find((el) => el.enabled && el.bounds[1] >= top && el.bounds[1] < bottom);
}

export function bookStay(device) {
  // Bug 2: close the promo sheet before touching anything under it.
  if (byRes(device.snapshot(), "promo_dismiss").length > 0) {
    tap(device, "Not now", (screen) => byRes(screen, "promo_dismiss")[0]);
  }

  // Bug 3: the filter shifts every ref, so the hotel is looked up only after it is applied.
  tap(device, "Free cancellation", (screen) => byRes(screen, "chip_free_cancel")[0]);
  tap(device, HOTEL, (screen) => byRes(screen, "hotel_card_title").find((el) => el.text === HOTEL));

  // Bug 4: choose the button by room and enabled state, not by index.
  tap(device, `Book ${ROOM}`, findBookButton);

  // Bug 1: read each amount from its own field and require the wording around it.
  const checkout = device.snapshot();
  const subtotalText = textOf(checkout, "room_subtotal");
  const nights = Number(capture(subtotalText, /total for (\d+) nights?$/));
  const roomSubtotalUsd = dollars(subtotalText, /^\$([\d,]+) total for/);
  const taxesUsd = dollars(textOf(checkout, "taxes_and_fees"), /^\+ \$([\d,]+) taxes and fees$/);
  const totalUsd = roomSubtotalUsd + taxesUsd;

  tap(device, "Confirm booking", (screen) => byRes(screen, "btn_confirm")[0]);

  const confirmed = device.snapshot();
  const chargedUsd = dollars(textOf(confirmed, "confirm_grand_total"), /\$([\d,]+)$/);
  if (chargedUsd !== totalUsd) throw new Error(`charged $${chargedUsd}, but checkout showed $${totalUsd}`);

  return {
    hotel: textOf(confirmed, "confirm_hotel"),
    room: capture(textOf(confirmed, "confirm_room"), /^([^,]+),/),
    nights,
    roomSubtotalUsd,
    taxesUsd,
    totalUsd,
    confirmationCode: capture(textOf(confirmed, "confirm_code"), /#([A-Z0-9-]+)$/),
  };
}
