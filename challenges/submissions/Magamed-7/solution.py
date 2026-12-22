"""StayBook booking agent for the Lusor mobile-agent debugging challenge."""

import re

RES = "com.staybook.app:id/"


def _res(el, name):
    return el["res"] == RES + name


def _find(screen, name, text=None, enabled=None):
    for el in screen["elements"]:
        if not _res(el, name):
            continue
        if text is not None and el["text"] != text:
            continue
        if enabled is not None and el["enabled"] != enabled:
            continue
        return el
    return None


def _money(text):
    match = re.search(r"\$\s*(\d+(?:\.\d+)?)", text or "")
    if not match:
        return 0
    value = float(match.group(1))
    return int(value) if value.is_integer() else value


def _tap_resolved(device, screen, resolve):
    # Resolve the target against the freshest screen we have. If the device says
    # the ref is stale, use the fresh screen it returns and resolve again instead
    # of restarting the flow.
    for _ in range(3):
        target = resolve(screen)
        if target is None:
            raise LookupError("target element not found on seq %s" % screen["seq"])
        try:
            return device.tap({"ref": target["ref"], "seq": screen["seq"]})
        except Exception as err:
            if getattr(err, "code", None) != "stale_ref":
                raise
            screen = getattr(err, "screen", None) or device.snapshot()
    raise RuntimeError("could not resolve a stable ref after 3 attempts")


def book_stay(device):
    screen = device.snapshot()

    # Bug 2: the StayBook Plus sheet swallows taps until "Not now" is pressed.
    # Never touch "Join Plus" (promo_accept).
    if _find(screen, "promo_dismiss") is not None:
        _tap_resolved(device, screen, lambda s: _find(s, "promo_dismiss"))
        screen = device.snapshot()

    # Free cancellation filter. It changes seq and shifts every ref after it.
    _tap_resolved(device, screen, lambda s: _find(s, "chip_free_cancel"))

    # Bug 3: read the filtered screen again, then resolve the hotel on it, so the
    # ref from the old snapshot is never reused.
    screen = device.snapshot()
    _tap_resolved(
        device, screen, lambda s: _find(s, "hotel_card_title", text="Harborview Hotel")
    )

    # Bug 4: "Standard Queen" is sold out (disabled Book at index 0). Pick the
    # enabled Book button and read the room name that sits above it.
    screen = device.snapshot()
    book = _find(screen, "btn_book", enabled=True)
    if book is None:
        raise LookupError("no enabled Book button on the rooms screen")
    room = ""
    best_top = -1
    for el in screen["elements"]:
        if _res(el, "room_title") and best_top < el["bounds"][1] <= book["bounds"][1]:
            best_top = el["bounds"][1]
            room = el["text"]
    _tap_resolved(
        device,
        screen,
        lambda s: _find(s, "btn_book", enabled=True),
    )

    # Bug 1: read the dollar figures by their own element, not the first "$".
    screen = device.snapshot()
    hotel_el = _find(screen, "checkout_hotel")
    room_el = _find(screen, "checkout_room")
    subtotal = _money(_find(screen, "room_subtotal")["text"])
    taxes = _money(_find(screen, "taxes_and_fees")["text"])
    nights_match = re.search(r"\((\d+)\s+nights?\)", room_el["text"] if room_el else "")
    nights = int(nights_match.group(1)) if nights_match else 0
    _tap_resolved(device, screen, lambda s: _find(s, "btn_confirm"))

    screen = device.snapshot()
    code_el = _find(screen, "confirm_code")
    code_match = re.search(r"#([A-Z0-9-]+)", code_el["text"]) if code_el else None

    return {
        "hotel": hotel_el["text"] if hotel_el else "Harborview Hotel",
        "room": room,
        "nights": nights,
        "room_subtotal_usd": subtotal,
        "taxes_usd": taxes,
        "total_usd": subtotal + taxes,
        "confirmation_code": code_match.group(1) if code_match else "",
    }
