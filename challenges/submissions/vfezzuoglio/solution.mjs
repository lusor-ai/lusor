function parseDollars(screen, res) {
  const el = screen.elements.find((item) => item.res === res);
  const match = el?.text.match(/\$(\d+)/);
  if (!match) throw new Error(`No dollar amount found for ${res}`);
  return Number(match[1]);
}

export function bookStay(device) {
  device.snapshot();
  device.tap({ text: "Not now" });
  const screen = device.snapshot();

  // Apply the filter (this moves to a new screen and shifts the refs)
  const filterChip = screen.elements.find((el) => el.text === "Free cancellation");
  device.tap({ ref: filterChip.ref, seq: screen.seq });

  // Re-read the screen, then find the hotel again
  const filtered = device.snapshot();
  const hotel = filtered.elements.find((el) => el.text === "Harborview Hotel");
  device.tap({ ref: hotel.ref, seq: filtered.seq });
  // Two rooms have a "Book" button; pick the one that is enabled
  const roomsScreen = device.snapshot();
  const firstBook = roomsScreen.elements.find((el) => el.text === "Book" && el.enabled);
  if (firstBook) {
    device.tap({ ref: firstBook.ref, seq: roomsScreen.seq });
  }

  // Read the subtotal and taxes by ID, not the promo price or nightly rate  
  const checkoutScreen = device.snapshot();
  const subtotal = parseDollars(checkoutScreen, "com.staybook.app:id/room_subtotal");
  const taxes = parseDollars(checkoutScreen, "com.staybook.app:id/taxes_and_fees");
  device.tap({ text: "Confirm booking" });

  const confirmedScreen = device.snapshot();
  const codeEl = confirmedScreen.elements.find((el) =>
    el.res === "com.staybook.app:id/confirm_code"
  );
  const codeMatch = codeEl?.text.match(/#([A-Z0-9-]+)/);

  return {
    hotel: "Harborview Hotel",
    room: "Deluxe King",
    nights: 3,
    roomSubtotalUsd: subtotal,
    taxesUsd: taxes,
    totalUsd: subtotal + taxes,
    confirmationCode: codeMatch ? codeMatch[1] : "",
  };
}
