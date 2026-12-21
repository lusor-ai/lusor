"""FreshBasket agent: resolves every element by resource id and state on a fresh snapshot, never by a cached eN ref."""
import re


def _is(el, res):
    return el["res"].endswith(":id/" + res)


def find(screen, res, enabled=True):
    for el in screen["elements"]:
        if _is(el, res) and (el["enabled"] or not enabled):
            return el
    state = "enabled " if enabled else ""
    raise LookupError(f"no {state}element with res {res!r} on screen {screen['name']!r}")


def _tap(device, res):
    screen = device.snapshot()
    for attempt in range(2):
        el = find(screen, res)
        try:
            result = device.tap({"ref": el["ref"], "seq": screen["seq"]})
        except Exception as err:
            # Screen changed under us: re-resolve once against the fresh screen the device hands back.
            if getattr(err, "code", None) != "stale_ref" or attempt:
                raise
            screen = err.screen
            continue
        if not result["ok"]:
            raise RuntimeError(f"tap on {res!r} failed: {result.get('reason')}")
        return


def _match(pattern, el):
    m = re.search(pattern, el["text"])
    if not m:
        raise ValueError(f"cannot parse {el['res']!r} text {el['text']!r}")
    return m


def run_grocery_order(device):
    screen = device.snapshot()
    if any(_is(el, "sheet_dismiss") for el in screen["elements"]):
        _tap(device, "sheet_dismiss")

    _tap(device, "btn_find_sub")

    # Duplicate "Choose" labels: take the first enabled one, and read its title from the same row.
    screen = device.snapshot()
    choose = find(screen, "btn_choose_sub")
    title = next(
        (el["text"] for el in screen["elements"] if _is(el, "sub_title") and el["bounds"][1] == choose["bounds"][1]),
        None,
    )
    if title is None:
        raise LookupError("no sub_title in the same row as the enabled btn_choose_sub")
    _tap(device, "btn_choose_sub")

    _tap(device, "btn_checkout")

    # Only the order_total element counts; "Was", unit and savings prices sit beside it as distractors.
    screen = device.snapshot()
    dollars, cents = _match(r"\$(\d+)\.(\d{2})", find(screen, "order_total")).groups()
    code = _match(r"#([A-Z]+-\d+)", find(screen, "order_code")).group(1)
    return {"substitute": title, "order_code": code, "total_cents": int(dollars) * 100 + int(cents)}
