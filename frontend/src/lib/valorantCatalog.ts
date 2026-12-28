export interface AgentCatalogEntry {
  key: string;
  name: string;
  role: "Duelist" | "Controller" | "Initiator" | "Sentinel";
  accent: string;
  faceCard: string;
  fullPortrait: string;
}

export interface AbilityCatalogEntry {
  abilityName: string;
  agentKey: string;
  agentName: string;
  agentFaceCard: string;
  abilityIcon: string;
  accent: string;
}

const UUIDS: Record<string, { name: string; uuid: string; role: AgentCatalogEntry["role"]; accent: string }> = {
  astra: { name: "Astra", uuid: "41fb69c1-4189-7b37-f117-bcaf1e96f1bf", role: "Controller", accent: "#A855F7" },
  breach: { name: "Breach", uuid: "5f8d3a7f-467b-97f3-062c-13acf203c006", role: "Initiator", accent: "#F97316" },
  brimstone: { name: "Brimstone", uuid: "9f0d8ba9-4140-b941-57d3-a7ad57c6b417", role: "Controller", accent: "#FB923C" },
  chamber: { name: "Chamber", uuid: "22697a3d-45bf-8dd7-4fec-84a9e28c69d7", role: "Sentinel", accent: "#FBBF24" },
  clove: { name: "Clove", uuid: "1dbf2edd-4729-0984-3115-daa5eed44993", role: "Controller", accent: "#EC4899" },
  cypher: { name: "Cypher", uuid: "117ed9e3-49f3-6512-3ccf-0cada7e3823b", role: "Sentinel", accent: "#38BDF8" },
  deadlock: { name: "Deadlock", uuid: "cc8b64c8-4b25-4ff9-6e7f-37b4da43d235", role: "Sentinel", accent: "#94A3B8" },
  fade: { name: "Fade", uuid: "dade69b4-4f5a-8528-247b-219e5a1facd6", role: "Initiator", accent: "#818CF8" },
  gekko: { name: "Gekko", uuid: "e370fa57-4757-3604-3648-499e1f642d3f", role: "Initiator", accent: "#A3E635" },
  harbor: { name: "Harbor", uuid: "95b78ed7-4637-86d9-7e41-71ba8c293152", role: "Controller", accent: "#06B6D4" },
  hush: { name: "Hush", uuid: "ddd5a15c-4fbe-42fa-3789-11a55ca5ee04", role: "Duelist", accent: "#8B5CF6" },
  iso: { name: "Iso", uuid: "0e38b510-41a8-5780-5e8f-568b2a4f2d6c", role: "Duelist", accent: "#8B5CF6" },
  jett: { name: "Jett", uuid: "add6443a-41bd-e414-f6ad-e58d267f4e95", role: "Duelist", accent: "#00D8FF" },
  kayo: { name: "KAY/O", uuid: "601dbbe7-43ce-be57-2a40-4abd24953621", role: "Initiator", accent: "#3B82F6" },
  killjoy: { name: "Killjoy", uuid: "1e58de9c-4950-5125-93e9-a0aee9f98746", role: "Sentinel", accent: "#FACC15" },
  miks: { name: "Miks", uuid: "7c8a4701-4de6-9355-b254-e09bc2a34b72", role: "Controller", accent: "#06B6D4" },
  neon: { name: "Neon", uuid: "bb2a4828-46eb-8cd1-e765-15848195d751", role: "Duelist", accent: "#22D3EE" },
  omen: { name: "Omen", uuid: "8e253930-4c05-31dd-1b6c-968525494517", role: "Controller", accent: "#6366F1" },
  phoenix: { name: "Phoenix", uuid: "eb93336a-449b-9c1b-0a54-a891f7921d69", role: "Duelist", accent: "#F97316" },
  raze: { name: "Raze", uuid: "f94c3b30-42be-e959-889c-5aa313dba261", role: "Duelist", accent: "#F59E0B" },
  reyna: { name: "Reyna", uuid: "a3bfb853-43b2-7238-a4f1-ad90e9e46bcc", role: "Duelist", accent: "#D946EF" },
  sage: { name: "Sage", uuid: "569fdd95-4d10-43ab-ca70-79becc718b46", role: "Sentinel", accent: "#10B981" },
  skye: { name: "Skye", uuid: "6f2a04ca-43e0-be17-7f36-b3908627744d", role: "Initiator", accent: "#34D399" },
  sova: { name: "Sova", uuid: "320b2a48-4d9b-a075-30f1-1f93a9b638fa", role: "Initiator", accent: "#38BDF8" },
  tejo: { name: "Tejo", uuid: "b444168c-4e35-8076-db47-ef9bf368f384", role: "Initiator", accent: "#FBBF24" },
  viper: { name: "Viper", uuid: "707eab51-4836-f488-046a-cda6bf494859", role: "Controller", accent: "#22C55E" },
  veto: { name: "Veto", uuid: "92eeef5d-43b5-1d4a-8d03-b3927a09034b", role: "Sentinel", accent: "#94A3B8" },
  vyse: { name: "Vyse", uuid: "efba5359-4016-a1e5-7626-b1ae76895940", role: "Sentinel", accent: "#C084FC" },
  waylay: { name: "Waylay", uuid: "df1cb487-4902-002e-5c17-d28e83e78588", role: "Duelist", accent: "#F472B6" },
  yoru: { name: "Yoru", uuid: "7f94d92c-4234-0a36-9646-3a87eb8b5c89", role: "Duelist", accent: "#60A5FA" },
};

function normSlug(raw: string): string {
  return (raw || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function resolveAgentRole(agentName?: string | null): AgentCatalogEntry["role"] | null {
  const normalized = normSlug(agentName || "");
  const key = normalized === "kay0" ? "kayo" : normalized;
  return UUIDS[key]?.role ?? null;
}

export function resolveAgentCatalog(agentName?: string | null): AgentCatalogEntry {
  const n = normSlug(agentName || "");
  const alias = n === "kayo" || n === "kay0" ? "kayo" : n;
  const hit = UUIDS[alias] || Object.entries(UUIDS).find(([k]) => alias.includes(k) || k.includes(alias))?.[1] || UUIDS.jett;
  const key = Object.entries(UUIDS).find(([, v]) => v === hit)?.[0] || "jett";
  return {
    key,
    name: hit.name,
    role: hit.role,
    accent: hit.accent,
    faceCard: `https://media.valorant-api.com/agents/${hit.uuid}/displayicon.png`,
    fullPortrait: `https://media.valorant-api.com/agents/${hit.uuid}/fullportrait.png`,
  };
}

// Slot mapping: ability1 | ability2 | grenade | ultimate
const ABILITY_TO_AGENT_SLOT: Record<string, { agent: string; slot: "ability1" | "ability2" | "grenade" | "ultimate"; label: string }> = {
  // Astra
  stars: { agent: "astra", slot: "ultimate", label: "Astral Stars" },
  astralform: { agent: "astra", slot: "ultimate", label: "Astral Form" },
  nebula: { agent: "astra", slot: "ability2", label: "Nebula" },
  nebuladissipate: { agent: "astra", slot: "ability2", label: "Nebula / Dissipate" },
  dissipate: { agent: "astra", slot: "ability2", label: "Dissipate" },
  novapulse: { agent: "astra", slot: "ability1", label: "Nova Pulse" },
  gravitywell: { agent: "astra", slot: "grenade", label: "Gravity Well" },
  cosmicdivide: { agent: "astra", slot: "ultimate", label: "Cosmic Divide" },
  // Omen
  darkcover: { agent: "omen", slot: "ability2", label: "Dark Cover" },
  paranoia: { agent: "omen", slot: "ability1", label: "Paranoia" },
  shroudedstep: { agent: "omen", slot: "grenade", label: "Shrouded Step" },
  fromtheshadows: { agent: "omen", slot: "ultimate", label: "From the Shadows" },
  // KAY/O
  zeropoint: { agent: "kayo", slot: "ability2", label: "ZERO/point" },
  flashdrive: { agent: "kayo", slot: "ability1", label: "FLASH/drive" },
  fragment: { agent: "kayo", slot: "grenade", label: "FRAG/ment" },
  nullcmd: { agent: "kayo", slot: "ultimate", label: "NULL/cmd" },
  // Jett
  updraft: { agent: "jett", slot: "ability1", label: "Updraft" },
  tailwind: { agent: "jett", slot: "ability2", label: "Tailwind" },
  cloudburst: { agent: "jett", slot: "grenade", label: "Cloudburst" },
  bladestorm: { agent: "jett", slot: "ultimate", label: "Blade Storm" },
  // Sova
  reconbolt: { agent: "sova", slot: "ability2", label: "Recon Bolt" },
  shockbolt: { agent: "sova", slot: "ability1", label: "Shock Bolt" },
  owldrone: { agent: "sova", slot: "grenade", label: "Owl Drone" },
  huntersfury: { agent: "sova", slot: "ultimate", label: "Hunter's Fury" },
  // Tejo
  guidedsalvo: { agent: "tejo", slot: "ability2", label: "Guided Salvo" },
  specialdelivery: { agent: "tejo", slot: "ability1", label: "Special Delivery" },
  stealthdrone: { agent: "tejo", slot: "grenade", label: "Stealth Drone" },
  armageddon: { agent: "tejo", slot: "ultimate", label: "Armageddon" },
  // Clove
  ruse: { agent: "clove", slot: "ability2", label: "Ruse" },
  meddle: { agent: "clove", slot: "ability1", label: "Meddle" },
  pickmeup: { agent: "clove", slot: "grenade", label: "Pick-Me-Up" },
  notdeadyet: { agent: "clove", slot: "ultimate", label: "Not Dead Yet" },
  // Viper
  toxicscreen: { agent: "viper", slot: "ability2", label: "Toxic Screen" },
  poisoncloud: { agent: "viper", slot: "ability1", label: "Poison Cloud" },
  snakebite: { agent: "viper", slot: "grenade", label: "Snake Bite" },
  viperspit: { agent: "viper", slot: "ultimate", label: "Viper's Pit" },
  // Brimstone
  skysmoke: { agent: "brimstone", slot: "ability2", label: "Sky Smoke" },
  incendiary: { agent: "brimstone", slot: "ability1", label: "Incendiary" },
  stimbeacon: { agent: "brimstone", slot: "grenade", label: "Stim Beacon" },
  orbitalstrike: { agent: "brimstone", slot: "ultimate", label: "Orbital Strike" },
  // Cypher
  spycam: { agent: "cypher", slot: "ability2", label: "Spycam" },
  cybercage: { agent: "cypher", slot: "ability1", label: "Cyber Cage" },
  trapwire: { agent: "cypher", slot: "grenade", label: "Trapwire" },
  neuraltheft: { agent: "cypher", slot: "ultimate", label: "Neural Theft" },
  // Killjoy
  turret: { agent: "killjoy", slot: "ability2", label: "Turret" },
  alarmbot: { agent: "killjoy", slot: "ability1", label: "Alarmbot" },
  nanoswarm: { agent: "killjoy", slot: "grenade", label: "Nanoswarm" },
  lockdown: { agent: "killjoy", slot: "ultimate", label: "Lockdown" },
  // Breach
  faultline: { agent: "breach", slot: "ability2", label: "Fault Line" },
  flashpoint: { agent: "breach", slot: "ability1", label: "Flashpoint" },
  aftershock: { agent: "breach", slot: "grenade", label: "Aftershock" },
  rollingthunder: { agent: "breach", slot: "ultimate", label: "Rolling Thunder" },
  // Fade
  haunt: { agent: "fade", slot: "ability2", label: "Haunt" },
  seize: { agent: "fade", slot: "ability1", label: "Seize" },
  prowler: { agent: "fade", slot: "grenade", label: "Prowler" },
  nightfall: { agent: "fade", slot: "ultimate", label: "Nightfall" },
  // Gekko
  dizzy: { agent: "gekko", slot: "ability2", label: "Dizzy" },
  wingman: { agent: "gekko", slot: "ability1", label: "Wingman" },
  moshpit: { agent: "gekko", slot: "grenade", label: "Mosh Pit" },
  thrash: { agent: "gekko", slot: "ultimate", label: "Thrash" },
  // Raze
  paintshells: { agent: "raze", slot: "ability2", label: "Paint Shells" },
  blastpack: { agent: "raze", slot: "ability1", label: "Blast Pack" },
  boombot: { agent: "raze", slot: "grenade", label: "Boom Bot" },
  showstopper: { agent: "raze", slot: "ultimate", label: "Showstopper" },
  // Neon
  highgear: { agent: "neon", slot: "ability2", label: "High Gear" },
  relaybolt: { agent: "neon", slot: "ability1", label: "Relay Bolt" },
  fastlane: { agent: "neon", slot: "grenade", label: "Fast Lane" },
  overdrive: { agent: "neon", slot: "ultimate", label: "Overdrive" },
  // Yoru
  gatecrash: { agent: "yoru", slot: "ability2", label: "Gatecrash" },
  blindside: { agent: "yoru", slot: "ability1", label: "Blindside" },
  fakeout: { agent: "yoru", slot: "grenade", label: "Fakeout" },
  dimensionaldrift: { agent: "yoru", slot: "ultimate", label: "Dimensional Drift" },
  // Harbor
  hightide: { agent: "harbor", slot: "ability2", label: "High Tide" },
  cove: { agent: "harbor", slot: "ability1", label: "Cove" },
  cascade: { agent: "harbor", slot: "grenade", label: "Cascade" },
  reckoning: { agent: "harbor", slot: "ultimate", label: "Reckoning" },
  // Skye
  guidinglight: { agent: "skye", slot: "ability2", label: "Guiding Light" },
  trailblazer: { agent: "skye", slot: "ability1", label: "Trailblazer" },
  regrowth: { agent: "skye", slot: "grenade", label: "Regrowth" },
  seekers: { agent: "skye", slot: "ultimate", label: "Seekers" },
  // Vyse
  arcrose: { agent: "vyse", slot: "ability2", label: "Arc Rose" },
  shear: { agent: "vyse", slot: "ability1", label: "Shear" },
  razorvine: { agent: "vyse", slot: "grenade", label: "Razorvine" },
  steelgarden: { agent: "vyse", slot: "ultimate", label: "Steel Garden" },
  // Deadlock
  barriermesh: { agent: "deadlock", slot: "ability2", label: "Barrier Mesh" },
  sonicsensor: { agent: "deadlock", slot: "ability1", label: "Sonic Sensor" },
  gravnet: { agent: "deadlock", slot: "grenade", label: "GravNet" },
  annihilation: { agent: "deadlock", slot: "ultimate", label: "Annihilation" },
  // Iso
  doubletap: { agent: "iso", slot: "ability2", label: "Double Tap" },
  undercut: { agent: "iso", slot: "ability1", label: "Undercut" },
  contingency: { agent: "iso", slot: "grenade", label: "Contingency" },
  killcontract: { agent: "iso", slot: "ultimate", label: "Kill Contract" },
  // Chamber
  rendezvous: { agent: "chamber", slot: "ability2", label: "Rendezvous" },
  headhunter: { agent: "chamber", slot: "ability1", label: "Headhunter" },
  trademark: { agent: "chamber", slot: "grenade", label: "Trademark" },
  tourdeforce: { agent: "chamber", slot: "ultimate", label: "Tour De Force" },
  // Sage
  healingorb: { agent: "sage", slot: "ability2", label: "Healing Orb" },
  sloworb: { agent: "sage", slot: "ability1", label: "Slow Orb" },
  barrierorb: { agent: "sage", slot: "grenade", label: "Barrier Orb" },
  resurrection: { agent: "sage", slot: "ultimate", label: "Resurrection" },
  // Phoenix
  hotHands: { agent: "phoenix", slot: "ability2", label: "Hot Hands" },
  curveball: { agent: "phoenix", slot: "ability1", label: "Curveball" },
  blaze: { agent: "phoenix", slot: "grenade", label: "Blaze" },
  runitback: { agent: "phoenix", slot: "ultimate", label: "Run It Back" },
  // Reyna
  dismiss: { agent: "reyna", slot: "ability2", label: "Dismiss" },
  devour: { agent: "reyna", slot: "ability1", label: "Devour" },
  leer: { agent: "reyna", slot: "grenade", label: "Leer" },
  empress: { agent: "reyna", slot: "ultimate", label: "Empress" },
};

export function resolveAbilityCatalog(rawAbility?: string | null, hintAgent?: string | null): AbilityCatalogEntry {
  const clean = normSlug(rawAbility || "");
  const exact = ABILITY_TO_AGENT_SLOT[clean] || Object.entries(ABILITY_TO_AGENT_SLOT).find(([k]) => clean.includes(k) || k.includes(clean))?.[1];
  const agentKey = exact?.agent || (hintAgent && hintAgent.toLowerCase() !== "agent" ? normSlug(hintAgent) : "omen");
  const agent = resolveAgentCatalog(agentKey);
  const slot = exact?.slot || "ability2";
  const uuid = UUIDS[agent.key]?.uuid || UUIDS.omen.uuid;
  const prettyName =
    exact?.label ||
    (rawAbility || "Utility")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (m) => m.toUpperCase());

  return {
    abilityName: prettyName,
    agentKey: agent.key,
    agentName: agent.name,
    agentFaceCard: agent.faceCard,
    abilityIcon: `https://media.valorant-api.com/agents/${uuid}/abilities/${slot}/displayicon.png`,
    accent: agent.accent,
  };
}

// Verified VCT Americas Team Signature 5-Player Rosters for Head-to-Head Collision & Playbook Face Cards
export interface VctRosterSlot {
  player: string;
  agent: string;
  role: string;
}

const VCT_ROSTERS: Record<string, VctRosterSlot[]> = {
  cloud9: [
    { player: "OXY", agent: "Jett", role: "ENTRY" },
    { player: "v1c", agent: "Omen", role: "SMOKE" },
    { player: "Xeppaa", agent: "Sova", role: "RECON" },
    { player: "mitch", agent: "KAY/O", role: "FLASH" },
    { player: "neT", agent: "Cypher", role: "LURK" },
  ],
  g2: [
    { player: "jawgemo", agent: "Neon", role: "ENTRY" },
    { player: "valyn", agent: "Astra", role: "SMOKE" },
    { player: "trent", agent: "Tejo", role: "RECON" },
    { player: "JonahP", agent: "Breach", role: "FLASH" },
    { player: "leaf", agent: "Vyse", role: "ANCHOR" },
  ],
  nrg: [
    { player: "mada", agent: "Jett", role: "ENTRY" },
    { player: "s0m", agent: "Omen", role: "SMOKE" },
    { player: "Ethan", agent: "KAY/O", role: "FLASH" },
    { player: "brawk", agent: "Sova", role: "RECON" },
    { player: "FNS", agent: "Killjoy", role: "IGL" },
  ],
  sentinels: [
    { player: "zekken", agent: "Raze", role: "ENTRY" },
    { player: "bang", agent: "Clove", role: "SMOKE" },
    { player: "N4RRATE", agent: "Fade", role: "RECON" },
    { player: "Zellsis", agent: "Breach", role: "FLASH" },
    { player: "johnqt", agent: "Cypher", role: "IGL" },
  ],
  mibr: [
    { player: "aspas", agent: "Jett", role: "ENTRY" },
    { player: "cortezia", agent: "Viper", role: "SMOKE" },
    { player: "artzin", agent: "KAY/O", role: "FLASH" },
    { player: "xenom", agent: "Omen", role: "CTRL" },
    { player: "nzr", agent: "Sova", role: "RECON" },
  ],
  leviat: [
    { player: "Demon1", agent: "Jett", role: "ENTRY" },
    { player: "kiNgg", agent: "Omen", role: "IGL" },
    { player: "tex", agent: "Killjoy", role: "ANCHOR" },
    { player: "C0M", agent: "Sova", role: "RECON" },
    { player: "natank", agent: "Breach", role: "FLASH" },
  ],
  furia: [
    { player: "havoc", agent: "Raze", role: "ENTRY" },
    { player: "heat", agent: "Chamber", role: "OP" },
    { player: "mwzera", agent: "Sova", role: "RECON" },
    { player: "Khalil", agent: "Omen", role: "SMOKE" },
    { player: "raafa", agent: "Killjoy", role: "IGL" },
  ],
  evilgeniuses: [
    { player: "icy", agent: "Jett", role: "ENTRY" },
    { player: "supamen", agent: "Omen", role: "SMOKE" },
    { player: "Derrek", agent: "Sova", role: "RECON" },
    { player: "NaturE", agent: "Breach", role: "IGL" },
    { player: "yay", agent: "Chamber", role: "OP" },
  ],
  kru: [
    { player: "keznit", agent: "Raze", role: "ENTRY" },
    { player: "Melser", agent: "Omen", role: "IGL" },
    { player: "Shyy", agent: "Cypher", role: "ANCHOR" },
    { player: "adverso", agent: "Sova", role: "RECON" },
    { player: "Mazino", agent: "KAY/O", role: "FLASH" },
  ],
  loud: [
    { player: "dgZin", agent: "Jett", role: "ENTRY" },
    { player: "pANcada", agent: "Omen", role: "SMOKE" },
    { player: "cauanzin", agent: "Sova", role: "RECON" },
    { player: "tuyz", agent: "Killjoy", role: "ANCHOR" },
    { player: "virtyy", agent: "Breach", role: "FLASH" },
  ],
  "100thieves": [
    { player: "Asuna", agent: "Raze", role: "ENTRY" },
    { player: "zander", agent: "Omen", role: "SMOKE" },
    { player: "eeiu", agent: "Sova", role: "RECON" },
    { player: "Boostio", agent: "Killjoy", role: "IGL" },
    { player: "Cryocells", agent: "Jett", role: "OP" },
  ],
  "2game": [
    { player: "silentzz", agent: "Jett", role: "ENTRY" },
    { player: "gobera", agent: "Omen", role: "SMOKE" },
    { player: "lz", agent: "Sova", role: "RECON" },
    { player: "pryze", agent: "Breach", role: "FLASH" },
    { player: "zap", agent: "Cypher", role: "IGL" },
  ],
};

export function resolveTeamRosterFaceCards(teamName?: string | null): VctRosterSlot[] {
  const n = normSlug(teamName || "");
  const key = Object.keys(VCT_ROSTERS).find((k) => n.includes(k) || k.includes(n));
  return VCT_ROSTERS[key || "cloud9"];
}