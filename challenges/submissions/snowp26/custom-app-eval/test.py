"""Offline test for the FreshBasket substitution agent: base fixture run plus shifted-ref run."""
import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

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


def run_scenario(label, fixture, expected):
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


def main():
    base = json.loads((HERE / "screens.json").read_text(encoding="utf-8"))
    failures = check_stale_ref(base)
    failures += run_scenario(
        "base",
        base,
        {"substitute": "Barista Oat Drink 1L", "order_code": "FB-2291", "total_cents": 2418},
    )
    for line in failures:
        print(f"FAIL: {line}")
    if failures:
        return 1
    print("PASS: all scenarios")
    return 0


if __name__ == "__main__":
    sys.exit(main())
