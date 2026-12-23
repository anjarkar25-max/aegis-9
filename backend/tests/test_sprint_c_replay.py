from __future__ import annotations

from backend.app.analytics.brief_engine import get_round_replay
from backend.app.core.store import get_store


def test_replays_have_no_massive_dead_air_gaps() -> None:
    store = get_store()
    sample_rounds = store.fetch_all(
        "SELECT series_id, map_name, round_number FROM rounds LIMIT 25"
    )
    for row in sample_rounds:
        replay = get_round_replay(row["series_id"], row["map_name"], int(row["round_number"]), store=store)
        clocks = [
            float(ev["clock_seconds"])
            for ev in replay["timeline"]
            if ev["type"] != "economy_setup" and ev.get("clock_seconds") is not None
        ]
        if len(clocks) >= 2:
            gaps = [clocks[i] - clocks[i - 1] for i in range(1, len(clocks))]
            assert max(gaps) <= 6.0, f"Dead air gap {max(gaps)}s in {row}"
