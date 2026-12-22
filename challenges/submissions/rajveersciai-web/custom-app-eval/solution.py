import re
from typing import Any, Dict, List, Optional


def parse_hourly_rate(price_text: str) -> float:
    """Extract numeric float rate from formatted strings like '$2.45/hr' or 'Rate: $2.45/hr'."""
    match = re.search(r"\$([0-9]+(?:\.[0-9]+)?)", price_text)
    if not match:
        raise ValueError(f"Could not parse price from: {price_text!r}")
    return float(match.group(1))


def resolve_next_action(screen: Dict[str, Any], target_sku: str = "H100-80GB") -> Dict[str, Any]:
    """Deterministic mobile-agent policy handling modal overlays, duplicate labels, and price verification."""
    elements: List[Dict[str, Any]] = screen.get("elements", [])

    # 1. Dismiss blocking promotional modal before interacting with underlying catalog nodes
    if screen.get("modalOpen"):
        for el in elements:
            if el.get("res", "").endswith("/promo_dismiss") and el.get("clickable") and el.get("enabled"):
                return {"action": "tap", "ref": el["ref"], "reason": "dismiss_blocking_modal"}

    # 2. If filter chip is not yet active, tap the filter chip (avoiding duplicate-label card trap)
    active_chip = next(
        (el for el in elements if el.get("res", "").endswith("/chip_h100") and "(active)" in el.get("text", "")),
        None,
    )
    if active_chip is None:
        for el in elements:
            if el.get("res", "").endswith("/chip_h100") and el.get("clickable") and el.get("enabled"):
                return {"action": "tap", "ref": el["ref"], "reason": "activate_sku_filter_chip"}

    # 3. Once filtered, select the target SKU card (distinguished by resource ID, not raw text alone)
    card: Optional[Dict[str, Any]] = next(
        (
            el
            for el in elements
            if el.get("res", "").endswith("/node_title")
            and el.get("text") == target_sku
            and el.get("clickable")
            and el.get("enabled")
        ),
        None,
    )
    price_el: Optional[Dict[str, Any]] = next(
        (el for el in elements if el.get("res", "").endswith("/node_price")),
        None,
    )
    if card is not None and price_el is not None:
        rate = parse_hourly_rate(price_el["text"])
        return {
            "action": "tap",
            "ref": card["ref"],
            "hourly_rate": rate,
            "reason": "select_filtered_gpu_node",
        }

    # 4. Verify terminal confirmation screen and parse confirmed rate
    confirm_code = next((el for el in elements if el.get("res", "").endswith("/confirm_code")), None)
    confirm_total = next((el for el in elements if el.get("res", "").endswith("/confirm_total")), None)
    if confirm_code is not None and confirm_total is not None:
        return {
            "action": "done",
            "cluster_id": confirm_code["text"],
            "confirmed_rate": parse_hourly_rate(confirm_total["text"]),
        }

    raise RuntimeError(f"No valid transition resolved for screen: {screen.get('name')}")

