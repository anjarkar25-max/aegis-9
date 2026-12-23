from __future__ import annotations

import json
import re
import sqlite3
import urllib.request
from functools import lru_cache
from pathlib import Path
from typing import Any


ASSETS_CACHE_PATH = Path(__file__).with_name("riot_assets.json")

AGENTS_API_URL = "https://valorant-api.com/v1/agents?isPlayableCharacter=true&language=en-US"
WEAPONS_API_URL = "https://valorant-api.com/v1/weapons?language=en-US"
MAPS_API_URL = "https://valorant-api.com/v1/maps?language=en-US"


def slugify_asset(value: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", "", (value or "").casefold())


def _hex_accent(colors: Any) -> str | None:
    if isinstance(colors, list) and colors and isinstance(colors[0], str):
        raw = colors[0].strip().lstrip("#")
        if len(raw) >= 6:
            return f"#{raw[:6].lower()}"
    return None


def _fetch_data(url: str, timeout: float = 25.0) -> list[dict[str, Any]]:
    request = urllib.request.Request(url, headers={"User-Agent": "STRATOS/3.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = json.load(response)
    data = payload.get("data")
    return data if isinstance(data, list) else []


def sync_riot_assets(timeout: float = 25.0) -> dict[str, Any]:
    """Fetch official VALORANT agents, abilities, weapons, and map splashes."""
    raw_agents = _fetch_data(AGENTS_API_URL, timeout=timeout)
    raw_weapons = _fetch_data(WEAPONS_API_URL, timeout=timeout)
    raw_maps = _fetch_data(MAPS_API_URL, timeout=timeout)

    agents: dict[str, dict[str, Any]] = {}
    abilities: dict[str, dict[str, Any]] = {}
    for item in raw_agents:
        name = str(item.get("displayName") or "").strip()
        if not name:
            continue
        key = slugify_asset(name)
        role = item.get("role") or {}
        agent_abilities: list[dict[str, Any]] = []
        for ability in item.get("abilities") or []:
            ab_name = str(ability.get("displayName") or "").strip()
            ab_icon = str(ability.get("displayIcon") or "").strip()
            slot = str(ability.get("slot") or "").strip()
            if not ab_name or not ab_icon:
                continue
            ab_slug = slugify_asset(ab_name)
            entry = {
                "name": ab_name,
                "agent": name,
                "slot": slot,
                "display_icon": ab_icon,
            }
            agent_abilities.append(entry)
            abilities[f"{key}:{ab_slug}"] = entry
            abilities.setdefault(ab_slug, entry)

        agents[key] = {
            "name": name,
            "slug": key,
            "display_icon": str(item.get("displayIcon") or ""),
            "full_portrait": str(item.get("fullPortraitV2") or item.get("fullPortrait") or ""),
            "killfeed_portrait": str(item.get("killfeedPortrait") or item.get("displayIcon") or ""),
            "role": str(role.get("displayName") or ""),
            "role_icon": str(role.get("displayIcon") or ""),
            "accent_color": _hex_accent(item.get("backgroundGradientColors")) or "#00aeef",
            "abilities": agent_abilities,
        }

    weapons: dict[str, dict[str, Any]] = {}
    for item in raw_weapons:
        name = str(item.get("displayName") or "").strip()
        if not name:
            continue
        key = slugify_asset(name)
        raw_cat = str(item.get("category") or "")
        category = raw_cat.split("::")[-1] if "::" in raw_cat else raw_cat
        weapons[key] = {
            "name": name,
            "slug": key,
            "category": category,
            "display_icon": str(item.get("displayIcon") or ""),
            "kill_stream_icon": str(item.get("killStreamIcon") or item.get("displayIcon") or ""),
        }

    maps: dict[str, dict[str, Any]] = {}
    for item in raw_maps:
        name = str(item.get("displayName") or "").strip()
        if not name:
            continue
        key = slugify_asset(name)
        splash = str(item.get("splash") or "")
        display_icon = str(item.get("displayIcon") or "")
        if not splash and not display_icon:
            continue
        maps[key] = {
            "name": name,
            "slug": key,
            "splash": splash,
            "list_view_icon": str(item.get("listViewIcon") or splash),
            "display_icon": display_icon,
        }

    bundle: dict[str, Any] = {
        "ready": True,
        "counts": {
            "agents": len(agents),
            "abilities": len(abilities),
            "weapons": len(weapons),
            "maps": len(maps),
        },
        "agents": agents,
        "abilities": abilities,
        "weapons": weapons,
        "maps": maps,
    }
    ASSETS_CACHE_PATH.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    load_riot_assets.cache_clear()
    return bundle


@lru_cache(maxsize=1)
def load_riot_assets() -> dict[str, Any]:
    if not ASSETS_CACHE_PATH.exists():
        return {
            "ready": False,
            "counts": {"agents": 0, "abilities": 0, "weapons": 0, "maps": 0},
            "agents": {},
            "abilities": {},
            "weapons": {},
            "maps": {},
        }
    try:
        raw = json.loads(ASSETS_CACHE_PATH.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return raw
    except (OSError, ValueError):
        pass
    return {
        "ready": False,
        "counts": {"agents": 0, "abilities": 0, "weapons": 0, "maps": 0},
        "agents": {},
        "abilities": {},
        "weapons": {},
        "maps": {},
    }


def get_riot_assets_payload() -> dict[str, Any]:
    return load_riot_assets()


def _report_sqlite_coverage(bundle: dict[str, Any]) -> None:
    db_matches = list(Path(".").rglob("stratos.sqlite"))
    if not db_matches:
        print("SQLite coverage skipped (stratos.sqlite not found).")
        return
    con = sqlite3.connect(db_matches[0])
    try:
        db_agents = [r[0] for r in con.execute("SELECT DISTINCT agent FROM ability_casts WHERE agent IS NOT NULL")]
        db_abilities = [r[0] for r in con.execute("SELECT DISTINCT ability_name FROM ability_casts WHERE ability_name IS NOT NULL")]
        db_weapons = [r[0] for r in con.execute("SELECT DISTINCT weapon_name FROM kills WHERE weapon_name IS NOT NULL")]
        db_maps = [r[0] for r in con.execute("SELECT DISTINCT map_name FROM rounds WHERE map_name IS NOT NULL")]
    finally:
        con.close()

    def check(label: str, values: list[str], table: dict[str, Any]) -> None:
        missed = sorted(v for v in values if slugify_asset(v) not in table)
        hit = len(values) - len(missed)
        print(f"  {label:<10} matched {hit}/{len(values)}" + (f" | unmatched: {missed[:10]}" if missed else ""))

    print("\nSQLite Asset Coverage:")
    check("agents", db_agents, bundle["agents"])
    check("abilities", db_abilities, bundle["abilities"])
    check("weapons", db_weapons, bundle["weapons"])
    check("maps", db_maps, bundle["maps"])


if __name__ == "__main__":
    synced = sync_riot_assets()
    c = synced["counts"]
    print(f"Synced {ASSETS_CACHE_PATH.name}: {c['agents']} agents, {c['abilities']} abilities, {c['weapons']} weapons, {c['maps']} maps")
    _report_sqlite_coverage(synced)