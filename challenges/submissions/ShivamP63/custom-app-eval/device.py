"""Offline stand-in for a phone running the fictional Northline app.

Taps take {ref, seq}, like Lusor snapshot refs. The live refresh is the unusual
part: the first Select tap on page 2 lands after the times have changed, so it
raises StaleRefError even though the agent did nothing wrong.
"""
import copy


class StaleRefError(Exception):
    code = "stale_ref"

    def __init__(self, ref, current_seq, screen):
        super().__init__(f"{ref} is stale; current seq is {current_seq}")
        self.current_seq = current_seq
        self.screen = screen


class Device:
    def __init__(self, fixture):
        self.fixture = copy.deepcopy(fixture)
        self.screens = {s["name"]: s for s in self.fixture["screens"]}
        self.current = self.fixture["screens"][0]
        self.stale_errors = 0
        self.payments = 0
        self.visited = [self.current["name"]]

    def snapshot(self):
        return {
            "seq": self.current["seq"],
            "name": self.current["name"],
            "app": self.fixture["app"],
            **{k: self.fixture["device"][k] for k in ("width", "height")},
            "elements": copy.deepcopy(self.current["elements"]),
        }

    def _go(self, name):
        self.current = self.screens[name]
        self.visited.append(name)
        return {"ok": True, "seq": self.current["seq"]}

    def _reject(self, reason):
        return {"ok": False, "seq": self.current["seq"], "reason": reason}

    def _stale(self, ref):
        self.stale_errors += 1
        return StaleRefError(ref, self.current["seq"], self.snapshot())

    def tap(self, target):
        ref = target["ref"]
        if target["seq"] != self.current["seq"]:
            raise self._stale(ref)
        el = next((e for e in self.current["elements"] if e["ref"] == ref), None)
        if el is None:
            raise self._stale(ref)

        name = el["res"].rsplit("/", 1)[-1]
        if self.current.get("modalOpen") and not name.startswith("alert_"):
            return self._reject("intercepted by the service alert")
        if not el["clickable"] or not el["enabled"]:
            return self._reject("control is not tappable")

        if name == "alert_dismiss":
            return self._go("departures_page_1")
        if name == "later_departures":
            return self._go("departures_page_2")
        if name == "select":
            if self.current["name"] == "departures_page_2":
                self._go("departures_page_2_live_refresh")
                raise self._stale(ref)
            self._copy_trip(el)
            return self._go("fare_review")
        if name == "pay":
            self.payments += 1
            return self._go("ticket_active")
        return self._reject(f"{name} leaves the booking flow")

    def _copy_trip(self, select):
        """Show whichever departure was tapped, right or wrong, on later screens."""
        elements = self.current["elements"]
        top = select["bounds"][1]
        card = next(
            e
            for e in elements
            if e["res"].endswith("/departure_card")
            and e["bounds"][1] <= top < e["bounds"][3]
        )
        for field in ("departs", "arrives"):
            source = next(
                e
                for e in elements
                if e["res"].endswith("/" + field)
                and card["bounds"][1] <= e["bounds"][1] < card["bounds"][3]
            )
            for name in ("fare_review", "ticket_active"):
                for e in self.screens[name]["elements"]:
                    if e["res"].endswith("/" + field):
                        e["text"] = source["text"]
