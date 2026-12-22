from __future__ import annotations

import json
import math
import urllib.request
from functools import lru_cache
from pathlib import Path
from typing import Any

from backend.app.core.minimap import MAP_API_URL, MAP_TRANSFORMS, world_to_minimap

CALLOUTS_CACHE_PATH = Path(__file__).with_name("map_callouts.json")


def _format_callout(region: str, super_region: str) -> str:
    reg = region.strip()
    sup = super_region.strip()
    if not reg:
        return sup or "Unlabeled Sector"
    if not sup:
        return reg
    if sup.casefold() in reg.casefold():
        return reg
    if sup in {"A", "B", "C", "Mid"}:
        return f"{sup} {reg}"
    if sup.casefold().endswith("side"):
        prefix = sup.split()[0]
        if prefix.casefold() in reg.casefold():
            return reg
        return f"{prefix} {reg}"
    return f"{sup} {reg}"


def _classify_site(super_region: str, region: str) -> str:
    sup = super_region.strip().casefold()
    reg = region.strip().casefold()
    if sup == "a" or reg.startswith("a "):
        return "A"
    if sup == "b" or reg.startswith("b "):
        return "B"
    if sup == "c" or reg.startswith("c "):
        return "C"
    if sup == "mid" or "mid" in reg or "market" in reg or "catwalk" in reg:
        return "Mid"
    return "Other"


def sync_map_callouts(timeout: float = 20.0) -> dict[str, list[dict[str, Any]]]:
    """Fetch official Riot callouts from valorant-api.com and project to calibrated UV."""
    active_names = {name.casefold(): name for name in MAP_TRANSFORMS}
    request = urllib.request.Request(MAP_API_URL, headers={"User-Agent": "STRATOS/2.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        maps = json.load(response).get("data", [])

    atlas: dict[str, list[dict[str, Any]]] = {}
    for map_data in maps:
        raw_name = str(map_data.get("displayName") or "")
        canonical = active_names.get(raw_name.casefold())
        if not canonical:
            continue
        entries: list[dict[str, Any]] = []
        for item in map_data.get("callouts") or []:
            loc = item.get("location") or {}
            if loc.get("x") is None or loc.get("y") is None:
                continue
            proj = world_to_minimap(canonical, float(loc["x"]), float(loc["y"]))
            region = str(item.get("regionName") or "").strip()
            super_region = str(item.get("superRegionName") or "").strip()
            entries.append({
                "region": region,
                "super_region": super_region,
                "callout": _format_callout(region, super_region),
                "site": _classify_site(super_region, region),
                "u": round(proj.u, 5),
                "v": round(proj.v, 5),
            })
        if entries:
            atlas[canonical.casefold()] = entries

    CALLOUTS_CACHE_PATH.write_text(json.dumps(atlas, indent=2), encoding="utf-8")
    load_callout_atlas.cache_clear()
    return atlas


@lru_cache(maxsize=1)
def load_callout_atlas() -> dict[str, list[dict[str, Any]]]:
    if not CALLOUTS_CACHE_PATH.exists():
        return {}
    try:
        raw = json.loads(CALLOUTS_CACHE_PATH.read_text(encoding="utf-8"))
        return {str(k).casefold(): v for k, v in raw.items() if isinstance(v, list)}
    except (OSError, ValueError):
        return {}


def resolve_callout(map_name: str | None, u: float | None, v: float | None) -> dict[str, Any]:
    if not map_name or u is None or v is None:
        return {"callout": "Unmapped Sector", "region": "Unknown", "super_region": "Other", "site": "Other", "distance_uv": None}

    entries = load_callout_atlas().get(map_name.casefold(), [])
    if not entries:
        return {"callout": f"{map_name.title()} Sector", "region": "Sector", "super_region": "Other", "site": "Other", "distance_uv": None}

    best = min(entries, key=lambda item: math.hypot(float(u) - float(item["u"]), float(v) - float(item["v"])))
    dist = round(math.hypot(float(u) - float(best["u"]), float(v) - float(best["v"])), 4)
    return {
        "callout": best["callout"],
        "region": best["region"],
        "super_region": best["super_region"],
        "site": best["site"],
        "distance_uv": dist,
    }


def summarize_site_bias(
    rows: list[dict[str, Any]],
    u_key: str,
    v_key: str,
) -> list[dict[str, Any]]:
    counts: dict[str, int] = {}
    for row in rows:
        map_name = row.get("map_name")
        u, v = row.get(u_key), row.get(v_key)
        if not map_name or u is None or v is None:
            continue
        site = resolve_callout(str(map_name), float(u), float(v))["site"]
        counts[site] = counts.get(site, 0) + 1

    total = sum(counts.values())
    if total == 0:
        return []

    order = {"A": 0, "Mid": 1, "B": 2, "C": 3, "Other": 4}
    return [
        {
            "site": site,
            "events": count,
            "share": round(count / total, 4),
        }
        for site, count in sorted(counts.items(), key=lambda item: (order.get(item[0], 9), -item[1]))
    ]


if __name__ == "__main__":
    synced = sync_map_callouts()
    summary = ", ".join(f"{name}: {len(items)}" for name, items in sorted(synced.items()))
    print(f"Synced {len(synced)} maps -> {CALLOUTS_CACHE_PATH.name} ({summary})")
