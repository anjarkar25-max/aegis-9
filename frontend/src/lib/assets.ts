import type { RiotAssetBundle, RiotAbilityAsset, RiotAgentAsset, RiotMapAsset, RiotWeaponAsset } from "@/lib/api";

export function slugifyAsset(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function findAgentAsset(
  bundle: RiotAssetBundle | null,
  agentName: string | null | undefined,
): RiotAgentAsset | null {
  if (!bundle || !agentName) return null;
  return bundle.agents[slugifyAsset(agentName)] ?? null;
}

export function findAbilityAsset(
  bundle: RiotAssetBundle | null,
  agentName: string | null | undefined,
  abilityName: string | null | undefined,
): RiotAbilityAsset | null {
  if (!bundle || !abilityName) return null;
  const abSlug = slugifyAsset(abilityName);
  if (agentName) {
    const exact = bundle.abilities[`${slugifyAsset(agentName)}:${abSlug}`];
    if (exact) return exact;
  }
  return bundle.abilities[abSlug] ?? null;
}

export function findWeaponAsset(
  bundle: RiotAssetBundle | null,
  weaponName: string | null | undefined,
): RiotWeaponAsset | null {
  if (!bundle || !weaponName) return null;
  return bundle.weapons[slugifyAsset(weaponName)] ?? null;
}

export function findMapAsset(
  bundle: RiotAssetBundle | null,
  mapName: string | null | undefined,
): RiotMapAsset | null {
  if (!bundle || !mapName) return null;
  return bundle.maps[slugifyAsset(mapName)] ?? null;
}