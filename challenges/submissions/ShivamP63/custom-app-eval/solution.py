"""Agent that buys a step-free transit fare arriving by a deadline.

It runs an observe, decide, act loop: read the screen, choose one action from
what is visible now, tap it, repeat. No ref or decision survives a tap.
"""
import re

MAX_STEPS = 20


class TripError(Exception):
    """The trip cannot be bought safely, so the agent stops."""


def find_all(screen, name):
    return [el for el in screen["elements"] if el["res"].endswith(":id/" + name)]


def find(screen, name):
    matches = find_all(screen, name)
    return matches[0] if matches else None


def text_of(screen, name):
    el = find(screen, name)
    if el is None:
        raise TripError(f"{name} is missing on screen {screen['name']}")
    return el["text"]


def minutes(text):
    """Turn '6:24 PM' into minutes after midnight so times can be compared."""
    match = re.search(r"(\d{1,2}):(\d{2}) (AM|PM)", text)
    if match is None:
        raise TripError(f"no time in {text!r}")
    hour, minute, half = int(match[1]), int(match[2]), match[3]
    return (hour % 12 + (12 if half == "PM" else 0)) * 60 + minute


def cents(text):
    """Turn '-$1.10' into -110. Whole cents avoid float rounding."""
    match = re.search(r"(-?)\$(\d+)\.(\d{2})", text)
    if match is None:
        raise TripError(f"no price in {text!r}")
    value = int(match[2]) * 100 + int(match[3])
    return -value if match[1] else value


def inside(inner, outer):
    return (
        inner[0] >= outer[0]
        and inner[1] >= outer[1]
        and inner[2] <= outer[2]
        and inner[3] <= outer[3]
    )


def read_departures(screen):
    """Group elements into cards by position, so each Select has its own row."""
    departures = []
    for card in find_all(screen, "departure_card"):
        row = {
            "name": screen["name"],
            "elements": [
                el for el in screen["elements"] if inside(el["bounds"], card["bounds"])
            ],
        }
        departures.append(
            {
                "line": text_of(row, "line_name"),
                "departs": minutes(text_of(row, "departs")),
                "arrives": minutes(text_of(row, "arrives")),
                "step_free": text_of(row, "access") == "Step-free",
                "select": find(row, "select"),
            }
        )
    return departures


def best_departure(screen, deadline):
    """Earliest arrival that is enabled, step-free and on time, or None."""
    options = [
        d
        for d in read_departures(screen)
        if d["select"] is not None
        and d["select"]["enabled"]
        and d["step_free"]
        and d["arrives"] <= deadline
    ]
    return min(options, key=lambda d: d["arrives"], default=None)


def check_review(screen, chosen, deadline):
    """Return the total only if the trip and the arithmetic are both right."""
    if chosen is None:
        raise TripError("reached the fare review without choosing a departure")
    departs = minutes(text_of(screen, "departs"))
    arrives = minutes(text_of(screen, "arrives"))
    if (departs, arrives) != (chosen["departs"], chosen["arrives"]):
        raise TripError("the review shows a different departure")
    if arrives > deadline:
        raise TripError("the reviewed trip arrives after the deadline")

    parts = ("base_fare", "transfer_credit", "booking_fee")
    total = cents(text_of(screen, "total_due"))
    if sum(cents(text_of(screen, part)) for part in parts) != total:
        raise TripError("the fare lines do not add up to the total")
    return total


def buy_fare(device, arrive_by):
    deadline = minutes(arrive_by)
    chosen = None
    total = None

    for _ in range(MAX_STEPS):
        screen = device.snapshot()

        if find(screen, "ticket_code"):
            if chosen is None or total is None:
                raise TripError("a ticket appeared that this run did not buy")
            return {
                "line": chosen["line"],
                "departs": text_of(screen, "departs").removeprefix("Departs "),
                "arrives": text_of(screen, "arrives").removeprefix("Arrives "),
                "total_cents": total,
                "ticket_code": text_of(screen, "ticket_code").removeprefix("Ticket "),
            }

        if find(screen, "alert_dismiss"):
            target = find(screen, "alert_dismiss")
        elif find(screen, "pay"):
            total = check_review(screen, chosen, deadline)
            target = find(screen, "pay")
        else:
            chosen = best_departure(screen, deadline)
            target = chosen["select"] if chosen else find(screen, "later_departures")

        if target is None or not target["enabled"]:
            raise TripError("no step-free departure arrives by the deadline")

        try:
            result = device.tap({"ref": target["ref"], "seq": screen["seq"]})
        except Exception as err:
            if getattr(err, "code", None) != "stale_ref":
                raise
            continue  # The tap did not land. Read the new screen and decide again.
        if not result["ok"]:
            raise TripError(f"tap rejected: {result['reason']}")

    raise TripError(f"gave up after {MAX_STEPS} steps")
