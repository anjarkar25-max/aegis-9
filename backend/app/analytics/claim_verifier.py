from __future__ import annotations

import re
from typing import Any, Iterable


_WEAPONS = (
    "Operator", "Outlaw", "Marshal", "Vandal", "Phantom", "Sheriff", "Ghost",
    "Judge", "Spectre", "Bulldog", "Guardian", "Stinger", "Classic", "Shorty",
    "Frenzy", "Odin", "Ares", "Bucky",
)
_COMMON_UNINDEXED_PLAYERS = ("TenZ", "aspas", "Demon1")
_NEUTRAL_REMOVAL = "Ungrounded tactical details were removed; no verified statement remains."


def _strings(value: Any) -> set[str]:
    if isinstance(value, str):
        return {value.strip()} if value.strip() else set()
    if isinstance(value, dict):
        return {str(key).strip() for key in value if str(key).strip()}
    if isinstance(value, Iterable):
        return {str(item).strip() for item in value if str(item).strip()}
    return set()


def _normalized(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip()).casefold()


def _name_mentions(text: str, names: set[str]) -> list[tuple[str, int, int]]:
    matches: list[tuple[str, int, int]] = []
    occupied: list[tuple[int, int]] = []
    for name in sorted(names, key=lambda item: (-len(item), item.casefold())):
        if not name:
            continue
        pattern = re.compile(rf"(?<!\w){re.escape(name)}(?!\w)", re.IGNORECASE)
        for match in pattern.finditer(text):
            if any(match.start() < end and start < match.end() for start, end in occupied):
                continue
            matches.append((match.group(0), match.start(), match.end()))
            occupied.append((match.start(), match.end()))
    return sorted(matches, key=lambda item: item[1])


def _number_entries(ground_truth: dict[str, Any]) -> list[tuple[str, float, str]]:
    raw = ground_truth.get("verified_numbers") or {}
    sources = ground_truth.get("verified_number_sources") or {}
    entries: list[tuple[str, float, str]] = []
    if not isinstance(raw, dict):
        return entries
    for key, values in raw.items():
        source = str(sources.get(key) or _source_for_metric(str(key)))
        candidates = values if isinstance(values, (list, tuple, set)) else [values]
        for value in candidates:
            if isinstance(value, bool) or value is None:
                continue
            if isinstance(value, str):
                # Coordinate strings and time labels are not scalar numeric facts.
                if re.fullmatch(r"\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*", value):
                    continue
                try:
                    number = float(value.strip().rstrip("%sS"))
                except (ValueError, AttributeError):
                    continue
            elif isinstance(value, (int, float)):
                number = float(value)
            else:
                continue
            if number == number and abs(number) != float("inf"):
                entries.append((str(key), number, source))
                if 0 < number <= 1 and any(token in str(key).casefold() for token in ("rate", "pct", "percent")):
                    entries.append((str(key), number * 100.0, source))
    return entries


def _source_for_metric(metric: str) -> str:
    normalized = metric.casefold()
    if any(token in normalized for token in ("utility", "cast", "ability", "clock", "lull")):
        table = "ability_casts"
    elif "round" in normalized or "sample" in normalized or "match" in normalized:
        table = "rounds"
    else:
        table = "kills"
    return f"SQLite {table} · {metric}"


def _numeric_metric_kind(text: str, start: int, unit: str) -> str:
    context = text[max(0, start - 28):start + 32].casefold()
    if unit in {"%", "percent", "percentage"}:
        return "percentage"
    if unit in {"s", "sec", "secs", "second", "seconds"}:
        return "duration"
    if unit.startswith("round"):
        return "rounds"
    if unit.startswith("cast"):
        return "casts"
    if unit.startswith("kill"):
        if re.search(r"\b(opening|first[- ]blood)\b", context):
            return "opening_kills"
        if re.search(r"\b(sniper|operator|outlaw|marshal|op)\b", context):
            return "sniper_kills"
        return "kills"
    return "number"


def _is_clock_component(text: str, start: int) -> bool:
    return any(match.start() <= start < match.end() for match in re.finditer(r"(?<!\d)\d{1,2}:\d{2}s?(?!\w)", text, re.IGNORECASE))


def _metric_matches(metric: str, kind: str) -> bool:
    key = re.sub(r"[^a-z0-9]+", "_", metric.casefold()).strip("_")
    if kind == "percentage":
        return any(token in key for token in ("pct", "percent", "rate", "win_rate"))
    if kind == "duration":
        return any(token in key for token in ("duration", "second", "clock", "lull"))
    if kind == "rounds":
        return "round" in key or "match" in key
    if kind == "casts":
        return "cast" in key or "ability" in key
    if kind == "opening_kills":
        return "opening" in key and "kill" in key
    if kind == "sniper_kills":
        return any(token in key for token in ("sniper", "operator", "op_kill")) and "kill" in key
    if kind == "kills":
        return "kill" in key and not any(token in key for token in ("opening", "sniper", "operator", "op_kill"))
    return True


def _coordinate_pairs(ground_truth: dict[str, Any]) -> list[tuple[float, float, str]]:
    pairs: list[tuple[float, float, str]] = []

    def add_pair(u: Any, v: Any, source: str) -> None:
        try:
            x, y = float(u), float(v)
        except (TypeError, ValueError):
            return
        if not (x == x and y == y and abs(x) != float("inf") and abs(y) != float("inf")):
            return
        pairs.append((x, y, source))
        if 0 <= x <= 1 and 0 <= y <= 1:
            pairs.append((x * 100.0, y * 100.0, source))

    direct = ground_truth.get("coordinate_pairs") or []
    if isinstance(direct, dict):
        direct = [direct]
    for item in direct if isinstance(direct, (list, tuple, set)) else []:
        if isinstance(item, dict):
            add_pair(item.get("u", item.get("x")), item.get("v", item.get("y")), str(item.get("source") or "SQLite kills · scoped coordinates"))
        elif isinstance(item, (list, tuple)) and len(item) >= 2:
            add_pair(item[0], item[1], "SQLite kills · scoped coordinates")

    numbers = ground_truth.get("verified_numbers") or {}
    if isinstance(numbers, dict):
        for key, value in numbers.items():
            if "coord" not in str(key).casefold() or not isinstance(value, str):
                continue
            match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*", value)
            if match:
                add_pair(match.group(1), match.group(2), str((ground_truth.get("verified_number_sources") or {}).get(key) or "SQLite kills · scoped coordinate"))

    if ground_truth.get("smoke_u") is not None and ground_truth.get("smoke_v") is not None:
        add_pair(ground_truth["smoke_u"], ground_truth["smoke_v"], "SQLite kills · killer_u/killer_v")
    return pairs


def _audit_one(text: str, ground_truth: dict[str, Any]) -> list[dict[str, str]]:
    claims: list[dict[str, str]] = []
    allowed_players = {_normalized(name) for name in _strings(ground_truth.get("allowed_players"))}
    all_players = _strings(ground_truth.get("all_known_players")) | set(_COMMON_UNINDEXED_PLAYERS)
    player_sources = ground_truth.get("player_sources") or {}
    for value, _, _ in _name_mentions(text, all_players):
        verified = _normalized(value) in allowed_players
        source = str(player_sources.get(value) or player_sources.get(_normalized(value)) or "SQLite kills/ability_casts · scoped roster")
        claims.append({"category": "player", "value": value, "status": "verified" if verified else "stripped", "source": source})

    allowed_weapons = {_normalized(name) for name in _strings(ground_truth.get("allowed_weapons"))}
    weapon_sources = ground_truth.get("weapon_sources") or {}
    for value, _, _ in _name_mentions(text, set(_WEAPONS)):
        verified = not allowed_weapons or _normalized(value) in allowed_weapons
        source = str(weapon_sources.get(value) or weapon_sources.get(_normalized(value)) or "SQLite kills · scoped weapon_name")
        claims.append({"category": "weapon", "value": value, "status": "verified" if verified else "stripped", "source": source})

    coordinate_sources = ground_truth.get("coordinate_sources") or {}
    coordinate_pattern = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?![\w]|\.\d)")
    grounded_coordinates = _coordinate_pairs(ground_truth)
    for match in coordinate_pattern.finditer(text):
        x, y = float(match.group(1)), float(match.group(2))
        verified_pair = next(
            ((gx, gy, source) for gx, gy, source in grounded_coordinates if abs(x - gx) < 0.005 and abs(y - gy) < 0.005),
            None,
        )
        value = f"{match.group(1)},{match.group(2)}"
        verified = verified_pair is not None
        source = str(coordinate_sources.get(value) or (verified_pair[2] if verified_pair else "SQLite kills · scoped killer_u/killer_v (no matching coordinate)"))
        claims.append({"category": "coordinate", "value": value, "status": "verified" if verified else "stripped", "source": source})

    weapon_prefix = "|".join(re.escape(weapon) for weapon in _WEAPONS)
    numeric_pattern = re.compile(
        rf"(?<![\w.])(?P<number>\d+(?:\.\d+)?)\s*(?:(?:{weapon_prefix})\s+)?"
        r"(?P<unit>%|percent(?:age)?\b|seconds?\b|secs?\b|s\b|kills?\b|rounds?\b|casts?\b)",
        re.IGNORECASE,
    )
    number_entries = _number_entries(ground_truth)
    for match in numeric_pattern.finditer(text):
        if _is_clock_component(text, match.start()):
            continue
        number = float(match.group("number"))
        unit = match.group("unit").casefold()
        kind = _numeric_metric_kind(text, match.start(), unit)
        relevant = [(key, value, source) for key, value, source in number_entries if _metric_matches(key, kind)]
        tolerance = 1.0 if kind in {"percentage", "duration"} else 1e-9
        found = next(((key, source) for key, value, source in relevant if abs(number - value) <= tolerance), None)
        metric_label = kind.replace("_", " ")
        source = found[1] if found else f"SQLite scoped metrics · {metric_label} (no matching value)"
        claims.append({
            "category": "stat",
            "value": match.group(0).strip(),
            "status": "verified" if found else "stripped",
            "source": source,
        })
    return claims


def _sentences(text: str) -> list[str]:
    return [part for part in re.split(r"(?<=[.!?])\s+|\n+", text.strip()) if part.strip()]


def _sanitize(text: str, ground_truth: dict[str, Any]) -> tuple[str, list[dict[str, str]]]:
    kept: list[str] = []
    audited: list[dict[str, str]] = []
    for sentence in _sentences(text):
        claims = _audit_one(sentence, ground_truth)
        audited.extend(claims)
        if not any(claim["status"] == "stripped" for claim in claims):
            kept.append(sentence)
    sanitized = " ".join(kept).strip()
    if text.strip() and not sanitized:
        sanitized = _NEUTRAL_REMOVAL
    return sanitized, audited


def verify_tactical_claims(
    text: str,
    ground_truth: dict[str, Any],
    extra_texts: list[str] | None = None,
) -> dict[str, Any]:
    """Audit recognizable tactical claims and remove sentences with unsupported facts.

    This is a deterministic pattern audit, not a semantic proof of every sentence.
    """
    safe_text = str(text or "")
    safe_extras = [str(value or "") for value in (extra_texts or [])]
    sanitized_text, claims = _sanitize(safe_text, ground_truth)
    sanitized_extras: list[str] = []
    for extra in safe_extras:
        sanitized, extra_claims = _sanitize(extra, ground_truth)
        sanitized_extras.append(sanitized)
        claims.extend(extra_claims)

    stripped_count = sum(claim["status"] == "stripped" for claim in claims)
    verified_count = sum(claim["status"] == "verified" for claim in claims)
    if stripped_count:
        status = "sanitized"
    elif verified_count:
        status = "verified"
    else:
        status = "no_claims"
    return {
        "status": status,
        "verified_count": verified_count,
        "stripped_count": stripped_count,
        "total_claims": len(claims),
        "evidence_rounds_count": int(ground_truth.get("evidence_rounds_count") or 0),
        "scope_label": str(ground_truth.get("scope_label") or "SQLite scoped telemetry"),
        "claims": claims,
        "sanitized_text": sanitized_text,
        "sanitized_extra_texts": sanitized_extras,
        "audit_note": "Deterministic pattern audit; unrecognized semantic claims may not be detected.",
    }