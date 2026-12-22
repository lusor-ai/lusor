/**
 * Solution for the StayBook mobile-agent debugging challenge.
 *
 * Strategy: every tap is resolved against a fresh snapshot using stable
 * accessibility/resource identifiers instead of cached generational refs.
 * If a ref does go stale, StaleRefError carries the current screen and we
 * re-resolve from it without restarting the flow.
 */

const NS = "com.staybook.app:id/";

function findElement(screen, { res, text, enabled = true, clickable = true }) {
  const matches = screen.elements.filter((el) => {
    if (res && el.res !== (el.res.startsWith(NS) ? `${NS}${res}` : res)) return false;
    if (text !== undefined && el.text !== text) return false;
    if (enabled !== null && el.enabled !== enabled) return false;
    if (clickable !== null && el.clickable !== clickable) return false;
    return true;
  });
  return matches[0] ?? null;
}

function tapResolved(device, criteria) {
  let screen = device.snapshot();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const el = findElement(screen, criteria);
    if (!el) {
      throw new Error(
        `No element matched ${JSON.stringify(criteria)} on seq ${screen.seq} (${screen.name})`
      );
    }

    try {
      const result = device.tap({ ref: el.ref, seq: screen.seq });
      if (!result.ok) {
        throw new Error(`Tap on "${el.text}" (${el.ref}) rejected: ${result.reason}`);
      }
      return result;
    } catch (err) {
      if (err && err.code === "stale_ref" && err.screen) {
        // Re-resolve against the fresh screen supplied by the harness;
        // never restart or clear active filters.
        screen = err.screen;
        continue;
      }
      throw err;
    }
  }

  throw new Error(`Exceeded stale-ref retries for ${JSON.stringify(criteria)}`);
}

function textOf(screen, res) {
  const el = findElement(screen, { res, enabled: null, clickable: null });
  if (!el) throw new Error(`Missing element with res "${res}" on seq ${screen.seq}`);
  return el.text;
}

function dollars(text) {
  const match = String(text).match(/\$(\d+(?:\.\d+)?)/);
  if (!match) throw new Error(`Could not parse dollar amount from "${text}"`);
  return Number(match[1]);
}

export function bookStay(device) {
  // Bug 2: a promo sheet intercepts taps until "Not now" is dismissed.
  const firstScreen = device.snapshot();
  if (findElement(firstScreen, { res: "promo_dismiss" })) {
    tapResolved(device, { res: "promo_dismiss" });
  }

  // Apply the filter before selecting a hotel.
  tapResolved(device, { res: "chip_free_cancel" });

  // Bug 3: the filter tap shifts generational refs. tapResolved re-reads the
  // current screen and re-resolves "Harborview Hotel" from scratch.
  tapResolved(device, { res: "hotel_card_title", text: "Harborview Hotel" });

  // Bug 4: two "Book" buttons share the same label; pick the enabled one.
  tapResolved(device, { res: "btn_book", enabled: true });

  // Bug 1: ignore the crossed-out promo price and nightly rate; read the
  // 3-night room subtotal and taxes by resource ID and derive the total.
  const checkout = device.snapshot();
  const roomSubtotalUsd = dollars(textOf(checkout, "room_subtotal"));
  const taxesUsd = dollars(textOf(checkout, "taxes_and_fees"));
  const totalUsd = roomSubtotalUsd + taxesUsd;
  const checkoutRoom = textOf(checkout, "checkout_room");
  const room = checkoutRoom.split(",")[0].trim();
  const nights = Number(checkoutRoom.match(/(\d+)\s+nights?/)?.[1] ?? 0);

  tapResolved(device, { res: "btn_confirm" });

  const confirmed = device.snapshot();
  const confirmationCode =
    textOf(confirmed, "confirm_code").match(/#([A-Z0-9-]+)/)?.[1] ?? "";

  return {
    hotel: textOf(confirmed, "confirm_hotel"),
    room,
    nights,
    roomSubtotalUsd,
    taxesUsd,
    totalUsd,
    confirmationCode,
  };
}
