"""Offline test for the FreshBasket substitution agent: base fixture run plus shifted-ref run."""
import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True  # a __pycache__ in the submission folder fails the validator's hygiene check

from solution import run_grocery_order  # noqa: E402


class StaleRefError(Exception):
    code = "stale_ref"

    def __init__(self, ref, screen):
        super().__init__(
            f"StaleRefError: ref {ref!r} is not valid on seq {screen['seq']}; "
            "re-resolve against err.screen and retry"
        )
        self.ref = ref
        self.screen = screen


class SimulatedDevice:
    """Fixture-driven device: an element's `next` is the seq a successful tap moves to."""

    def __init__(self, fixture):
        self._screens = {s["seq"]: s for s in copy.deepcopy(fixture["screens"])}
        self.seq = fixture["screens"][0]["seq"]
        self.history = []

    def snapshot(self):
        screen = self._screens[self.seq]
        return {"seq": self.seq, "name": screen["name"], "elements": copy.deepcopy(screen["elements"])}

    def tap(self, target):
        ref = target.get("ref")
        el = next((e for e in self._screens[self.seq]["elements"] if e["ref"] == ref), None)
        if target.get("seq") != self.seq or el is None:
            self.history.append({"seq": self.seq, "ref": ref, "ok": False, "reason": "stale_ref"})
            raise StaleRefError(ref, self.snapshot())

        if not el["clickable"]:
            reason = "not clickable"
        elif not el["enabled"]:
            reason = "disabled"
        elif el.get("blocked"):
            reason = "intercepted by overlay"
        elif "next" not in el:
            reason = "no transition"
        else:
            reason = None

        entry = {"seq": self.seq, "ref": ref, "res": el["res"], "ok": reason is None}
        if reason:
            entry["reason"] = reason
            self.history.append(entry)
            return {"ok": False, "seq": self.seq, "reason": reason}
        self.history.append(entry)
        self.seq = el["next"]
        return {"ok": True, "seq": self.seq}


def build_shifted(base):
    """Insert a banner above the targets on the substitutes and cart screens, renumber refs, change dynamic values."""
    fixture = copy.deepcopy(base)
    for screen in fixture["screens"]:
        if screen["name"] in ("substitutes", "cart_updated"):
            screen["elements"].insert(1, {
                "ref": "", "text": "Members save 5%", "desc": "Member promo banner",
                "res": "com.example.freshbasket:id/member_banner", "bounds": [48, 230, 1032, 300],
                "clickable": False, "enabled": True,
            })
        for i, el in enumerate(screen["elements"]):
            el["ref"] = f"e{i}"
            if el["text"] == "Barista Oat Drink 1L":
                el["text"] = "Meadow Barista Oat 1L"
            elif el["res"].endswith(":id/order_total"):
                el["text"] = "Order total $31.07"
            elif el["res"].endswith(":id/order_code"):
                el["text"] = "Order #FB-7730"
    return fixture


# (seq tapped on, resource id) for every successful tap, in order: 1 -> 2 -> 3 -> 4 -> 5.
EXPECTED_TAPS = [(1, "sheet_dismiss"), (2, "btn_find_sub"), (3, "btn_choose_sub"), (4, "btn_checkout")]


def run_scenario(label, fixture, expected, expected_taps=EXPECTED_TAPS):
    device = SimulatedDevice(fixture)
    try:
        result = run_grocery_order(device)
    except Exception as err:  # report, don't crash the whole test
        return [f"{label}: agent raised {type(err).__name__}: {err}"]
    failures = []
    if result != expected:
        failures.append(f"{label}: result {result!r} != expected {expected!r}")
    last_seq = fixture["screens"][-1]["seq"]
    if device.seq != last_seq:
        failures.append(f"{label}: ended on seq {device.seq}, expected {last_seq}")
    taps = [(h["seq"], h["res"].rsplit("/", 1)[1]) for h in device.history if h["ok"]]
    if taps != expected_taps:
        failures.append(f"{label}: transitions {taps!r} != expected {expected_taps!r}")
    bad = [h for h in device.history if not h["ok"]]
    if bad:
        failures.append(f"{label}: failed taps (disabled/blocked/stale/no-op): {bad!r}")
    return failures


def check_stale_ref(fixture):
    device = SimulatedDevice(fixture)
    first = device.snapshot()
    dismiss = next(e for e in first["elements"] if e["res"].endswith(":id/sheet_dismiss"))
    device.tap({"ref": dismiss["ref"], "seq": first["seq"]})
    try:
        device.tap({"ref": dismiss["ref"], "seq": first["seq"]})
    except StaleRefError as err:
        return [] if err.screen["seq"] == device.seq else ["stale_ref: err.screen is not the current screen"]
    return ["stale_ref: reusing a ref from an old seq did not raise StaleRefError"]


class FlakyDevice(SimulatedDevice):
    """Raises one StaleRefError on the first tap, as if the screen re-rendered after the snapshot."""

    def tap(self, target):
        if not getattr(self, "_flaked", False):
            self._flaked = True
            raise StaleRefError(target.get("ref"), self.snapshot())
        return super().tap(target)


def check_stale_retry(fixture):
    try:
        result = run_grocery_order(FlakyDevice(fixture))
    except Exception as err:
        return [f"stale retry: agent did not recover from one StaleRefError: {err!r}"]
    return [] if result["order_code"] == "FB-2291" else [f"stale retry: wrong result {result!r}"]


def check_missing_element(fixture):
    broken = copy.deepcopy(fixture)
    last = broken["screens"][-1]
    last["elements"] = [e for e in last["elements"] if not e["res"].endswith(":id/order_total")]
    for i, el in enumerate(last["elements"]):
        el["ref"] = f"e{i}"
    try:
        run_grocery_order(SimulatedDevice(broken))
    except LookupError as err:
        return [] if "order_total" in str(err) else [f"missing element: LookupError lacks res name: {err}"]
    except Exception as err:
        return [f"missing element: expected LookupError, got {type(err).__name__}: {err}"]
    return ["missing element: agent returned a result with no order_total on screen"]


def main():
    base = json.loads((HERE / "screens.json").read_text(encoding="utf-8"))
    failures = check_stale_ref(base) + check_stale_retry(base) + check_missing_element(base)
    failures += run_scenario(
        "base",
        base,
        {"substitute": "Barista Oat Drink 1L", "order_code": "FB-2291", "total_cents": 2418},
    )
    failures += run_scenario(
        "shifted",
        build_shifted(base),
        {"substitute": "Meadow Barista Oat 1L", "order_code": "FB-7730", "total_cents": 3107},
    )
    for line in failures:
        print(f"FAIL: {line}")
    if failures:
        return 1
    print("PASS: all scenarios")
    return 0


if __name__ == "__main__":
    sys.exit(main())
