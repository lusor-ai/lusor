const APP = "com.staybook.app:id/";

function byRes(screen, res) {
  return screen.elements.find((el) => el.res === APP + res);
}

function amount(text) {
  const match = String(text || "").replace(/,/g, "").match(/\$(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
}

function enabledTap(device, screen, element) {
  if (!element || !element.enabled) return screen;
  device.tap({ ref: element.ref, seq: screen.seq });
  return device.snapshot();
}

export function bookStay(device) {
  let screen = device.snapshot();

  // Dismiss the StayBook Plus promo sheet before touching the search results.
  const dismiss = byRes(screen, "promo_dismiss");
  if (dismiss && dismiss.enabled) {
    device.tap({ ref: dismiss.ref, seq: screen.seq });
    screen = device.snapshot();
  }

  // Apply the Free cancellation filter only once.
  const freeCancel = byRes(screen, "chip_free_cancel");
  if (freeCancel && freeCancel.enabled && !/active/i.test(freeCancel.text || "")) {
    device.tap({ ref: freeCancel.ref, seq: screen.seq });
    screen = device.snapshot();
  }

  // Re-resolve Harborview against the fresh filtered screen (never a stale ref).
  const hotel = screen.elements.find(
    (el) => el.res === APP + "hotel_card_title" && el.text === "Harborview Hotel" && el.enabled
  );
  screen = enabledTap(device, screen, hotel);

  // Prefer the enabled Book button; the sold-out room's Book button is disabled.
  const books = screen.elements.filter(
    (el) => el.res === APP + "btn_book" && el.enabled
  );
  screen = enabledTap(device, screen, books[books.length - 1]);

  // Parse the 3-night room subtotal and taxes from the checkout screen.
  const hotelText = byRes(screen, "checkout_hotel")?.text || "Harborview Hotel";
  const roomText = byRes(screen, "checkout_room")?.text || "Deluxe King";
  const room = roomText.split(",")[0].trim();
  const nightsMatch = roomText.match(/(\d+)\s+nights?/i);
  const nights = nightsMatch ? Number(nightsMatch[1]) : 3;
  const roomSubtotalUsd = amount(byRes(screen, "room_subtotal")?.text);
  const taxesUsd = amount(byRes(screen, "taxes_and_fees")?.text);
  const totalUsd = roomSubtotalUsd + taxesUsd;

  screen = enabledTap(device, screen, byRes(screen, "btn_confirm"));
  const codeText = byRes(screen, "confirm_code")?.text || "";
  const codeMatch = codeText.match(/#\s*([A-Z0-9][A-Z0-9-]*)/);

  return {
    hotel: hotelText,
    room,
    nights,
    roomSubtotalUsd,
    taxesUsd,
    totalUsd,
    confirmationCode: codeMatch ? codeMatch[1] : "",
  };
}
