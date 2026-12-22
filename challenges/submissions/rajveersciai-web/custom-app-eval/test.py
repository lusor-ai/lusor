import json
from pathlib import Path
from solution import parse_hourly_rate, resolve_next_action


def main() -> None:
    screens_path = Path(__file__).resolve().parent / "screens.json"
    payload = json.loads(screens_path.read_text(encoding="utf-8"))
    screens = payload["screens"]

    # Step 1: Must dismiss blocking promotional modal instead of clicking underlying card
    step1 = resolve_next_action(screens[0])
    assert step1 == {"action": "tap", "ref": "e2", "reason": "dismiss_blocking_modal"}, step1

    # Step 2: Must tap filter chip (e1) rather than duplicate-label card (e3)
    step2 = resolve_next_action(screens[1])
    assert step2 == {"action": "tap", "ref": "e1", "reason": "activate_sku_filter_chip"}, step2

    # Step 3: Filtered screen -> tap H100 card (e3) and parse $2.45/hr cleanly
    step3 = resolve_next_action(screens[2])
    assert step3 == {
        "action": "tap",
        "ref": "e3",
        "hourly_rate": 2.45,
        "reason": "select_filtered_gpu_node",
    }, step3

    # Step 4: Terminal confirmation screen -> verify cluster ID and rate parity
    step4 = resolve_next_action(screens[3])
    assert step4 == {
        "action": "done",
        "cluster_id": "Cluster GPU-9041",
        "confirmed_rate": 2.45,
    }, step4
    assert step4["confirmed_rate"] == step3["hourly_rate"]

    # Edge-case unit checks for price_parsing
    assert parse_hourly_rate("$0.99/hr") == 0.99
    assert parse_hourly_rate("Rate: $12.50/hr") == 12.50

    print("All CloudGPU Console mobile-agent evaluation tests passed.")


if __name__ == "__main__":
    main()

