import json
import urllib.request
from typing import NamedTuple


MAP_API_URL = "https://valorant-api.com/v1/maps?language=en-US"

MAP_TRANSFORMS: dict[str, dict[str, float | str]] = {
    "Abyss": {
        "xMultiplier": 0.000081,
        "yMultiplier": -0.000081,
        "xScalarToAdd": 0.5,
        "yScalarToAdd": 0.5,
        "display_image_url": "https://media.valorant-api.com/maps/224b0a95-48b9-f703-1bd8-67aca101a61f/displayicon.png",
    },
    "Ascent": {
        "xMultiplier": 0.00007,
        "yMultiplier": -0.00007,
        "xScalarToAdd": 0.813895,
        "yScalarToAdd": 0.573242,
        "display_image_url": "https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/displayicon.png",
    },
    "Bind": {
        "xMultiplier": 0.000059,
        "yMultiplier": -0.000059,
        "xScalarToAdd": 0.576941,
        "yScalarToAdd": 0.967566,
        "display_image_url": "https://media.valorant-api.com/maps/2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba/displayicon.png",
    },
    "Breeze": {
        "xMultiplier": 0.00007,
        "yMultiplier": -0.00007,
        "xScalarToAdd": 0.465123,
        "yScalarToAdd": 0.833078,
        "display_image_url": "https://media.valorant-api.com/maps/2fb9a4fd-47b8-4e7d-a969-74b4046ebd53/displayicon.png",
    },
    "Corrode": {
        "xMultiplier": 0.00007,
        "yMultiplier": -0.00007,
        "xScalarToAdd": 0.526158,
        "yScalarToAdd": 0.5,
        "display_image_url": "https://media.valorant-api.com/maps/1c18ab1f-420d-0d8b-71d0-77ad3c439115/displayicon.png",
    },
    "Fracture": {
        "xMultiplier": 0.000078,
        "yMultiplier": -0.000078,
        "xScalarToAdd": 0.556952,
        "yScalarToAdd": 1.155886,
        "display_image_url": "https://media.valorant-api.com/maps/b529448b-4d60-346e-e89e-00a4c527a405/displayicon.png",
    },
    "Haven": {
        "xMultiplier": 0.000075,
        "yMultiplier": -0.000075,
        "xScalarToAdd": 1.09345,
        "yScalarToAdd": 0.642728,
        "display_image_url": "https://media.valorant-api.com/maps/2bee0dc9-4ffe-519b-1cbd-7fbe763a6047/displayicon.png",
    },
    "Icebox": {
        "xMultiplier": 0.000072,
        "yMultiplier": -0.000072,
        "xScalarToAdd": 0.460214,
        "yScalarToAdd": 0.304687,
        "display_image_url": "https://media.valorant-api.com/maps/e2ad5c54-4114-a870-9641-8ea21279579a/displayicon.png",
    },
    "Lotus": {
        "xMultiplier": 0.000072,
        "yMultiplier": -0.000072,
        "xScalarToAdd": 0.454789,
        "yScalarToAdd": 0.917752,
        "display_image_url": "https://media.valorant-api.com/maps/2fe4ed3a-450a-948b-6d6b-e89a78e680a9/displayicon.png",
    },
    "Pearl": {
        "xMultiplier": 0.000078,
        "yMultiplier": -0.000078,
        "xScalarToAdd": 0.480469,
        "yScalarToAdd": 0.916016,
        "display_image_url": "https://media.valorant-api.com/maps/fd267378-4d1d-484f-ff52-77821ed10dc2/displayicon.png",
    },
    "Split": {
        "xMultiplier": 0.000078,
        "yMultiplier": -0.000078,
        "xScalarToAdd": 0.842188,
        "yScalarToAdd": 0.697578,
        "display_image_url": "https://media.valorant-api.com/maps/d960549e-485c-e861-8d71-aa9d1aed12a2/displayicon.png",
    },
    "Sunset": {
        "xMultiplier": 0.000078,
        "yMultiplier": -0.000078,
        "xScalarToAdd": 0.5,
        "yScalarToAdd": 0.515625,
        "display_image_url": "https://media.valorant-api.com/maps/92584fbe-486a-b1b2-9faa-39b0f486b498/displayicon.png",
    },
}


class MinimapProjection(NamedTuple):
    u: float
    v: float
    out_of_bounds: bool


def _canonical_map_name(map_name: str) -> str:
    normalized = map_name.casefold()
    for name in MAP_TRANSFORMS:
        if name.casefold() == normalized:
            return name
    raise KeyError(f"Unknown VALORANT map: {map_name}")


def world_to_minimap(map_name: str, x: float, y: float) -> MinimapProjection:
    transform = MAP_TRANSFORMS[_canonical_map_name(map_name)]
    u = float(y) * float(transform["xMultiplier"]) + float(transform["xScalarToAdd"])
    v = float(x) * float(transform["yMultiplier"]) + float(transform["yScalarToAdd"])
    return MinimapProjection(u, v, not (0.0 <= u <= 1.0 and 0.0 <= v <= 1.0))


def refresh_map_transforms(timeout: float = 20.0) -> dict[str, dict[str, float | str]]:
    """Refresh active-pool transforms and display images from valorant-api.com."""
    active_names = set(MAP_TRANSFORMS)
    request = urllib.request.Request(MAP_API_URL, headers={"User-Agent": "STRATOS/1.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        maps = json.load(response).get("data", [])

    refreshed: dict[str, dict[str, float | str]] = {}
    for map_data in maps:
        name = map_data.get("displayName")
        if name not in active_names:
            continue
        if any(map_data.get(key) is None for key in (
            "xMultiplier", "yMultiplier", "xScalarToAdd", "yScalarToAdd"
        )):
            continue
        refreshed[name] = {
            "xMultiplier": float(map_data["xMultiplier"]),
            "yMultiplier": float(map_data["yMultiplier"]),
            "xScalarToAdd": float(map_data["xScalarToAdd"]),
            "yScalarToAdd": float(map_data["yScalarToAdd"]),
            "display_image_url": str(map_data.get("displayIcon") or ""),
        }
    MAP_TRANSFORMS.update(refreshed)
    return {name: dict(values) for name, values in MAP_TRANSFORMS.items()}