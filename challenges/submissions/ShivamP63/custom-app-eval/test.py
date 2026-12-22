"""Run the agent on the base fixture, a shifted copy, and two unsafe cases."""
import copy
import json
import unittest
from pathlib import Path

from device import Device
from solution import TripError, buy_fare

BASE = json.loads(Path(__file__).with_name("screens.json").read_text(encoding="utf-8"))
ALL_SCREENS = [screen["name"] for screen in BASE["screens"]]


def set_text(fixture, screen_name, field, text, index=0):
    screen = next(s for s in fixture["screens"] if s["name"] == screen_name)
    matches = [e for e in screen["elements"] if e["res"].endswith("/" + field)]
    matches[index]["text"] = text


def shifted_fixture():
    """Add a banner to every screen, reverse the cards' order in the tree,
    renumber every ref, and change the times, prices and ticket code."""
    fixture = copy.deepcopy(BASE)

    # Express 9 is no longer delayed much, so it wins instead of Bus 40.
    refreshed = "departures_page_2_live_refresh"
    set_text(fixture, refreshed, "arrives", "Arrives 6:22 PM", index=0)
    set_text(fixture, refreshed, "arrives", "Arrives 6:29 PM", index=2)
    set_text(fixture, "fare_review", "base_fare", "Adult single $4.10")
    set_text(fixture, "fare_review", "transfer_credit", "Transfer credit -$0.85")
    set_text(fixture, "fare_review", "booking_fee", "Booking fee $0.35")
    set_text(fixture, "fare_review", "total_due", "Total due $3.60")
    set_text(fixture, "ticket_active", "ticket_code", "Ticket NL-99502")

    for screen in fixture["screens"]:
        banner = {
            "text": "Holiday fares from $1.00",
            "desc": "Announcement",
            "res": "com.example.northline:id/banner",
            "bounds": [0, 0, 1080, 50],
            "clickable": False,
            "enabled": True,
        }
        screen["elements"] = [banner] + screen["elements"][::-1]
        for i, el in enumerate(screen["elements"]):
            el["ref"] = f"e{i}"
    return fixture


class BuyFareTest(unittest.TestCase):
    def test_base_run(self):
        device = Device(BASE)
        self.assertEqual(
            buy_fare(device, arrive_by="6:30 PM"),
            {
                "line": "Bus 40",
                "departs": "6:05 PM",
                "arrives": "6:24 PM",
                "total_cents": 245,
                "ticket_code": "NL-40718",
            },
        )
        self.assertEqual(device.visited, ALL_SCREENS)
        self.assertEqual((device.stale_errors, device.payments), (1, 1))

    def test_shifted_run(self):
        device = Device(shifted_fixture())
        self.assertEqual(
            buy_fare(device, arrive_by="6:30 PM"),
            {
                "line": "Express 9",
                "departs": "5:58 PM",
                "arrives": "6:22 PM",
                "total_cents": 360,
                "ticket_code": "NL-99502",
            },
        )
        self.assertEqual(device.visited, ALL_SCREENS)
        self.assertEqual((device.stale_errors, device.payments), (1, 1))

    def test_stops_when_nothing_arrives_in_time(self):
        device = Device(BASE)
        with self.assertRaisesRegex(TripError, "no step-free departure"):
            buy_fare(device, arrive_by="6:15 PM")
        self.assertEqual(device.payments, 0)

    def test_does_not_pay_when_total_is_wrong(self):
        fixture = copy.deepcopy(BASE)
        set_text(fixture, "fare_review", "total_due", "Total due $9.45")
        device = Device(fixture)
        with self.assertRaisesRegex(TripError, "do not add up"):
            buy_fare(device, arrive_by="6:30 PM")
        self.assertEqual(device.payments, 0)


if __name__ == "__main__":
    unittest.main()
