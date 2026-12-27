import { resolveAgentCatalog } from "@/lib/valorantCatalog";

export type StageArchetype = "seismic" | "wind" | "shadow" | "recon";

export interface AgentKitAbility {
  key: "Q" | "E" | "X";
  name: string;
  slot: "ability1" | "ability2" | "ultimate";
  icon: string;
  charges: number;
  desc: string;
  tacticalNote: string;
}

export interface AgentStageKit {
  agentKey: string;
  agentName: string;
  role: string;
  archetype: StageArchetype;
  accent: string;
  secondaryAccent: string;
  ultCallout: string;
  faceCard: string;
  fullPortrait: string;
  backgroundUrl: string;
  abilities: [AgentKitAbility, AgentKitAbility, AgentKitAbility];
}

interface RawKitSpec {
  uuid: string;
  archetype: StageArchetype;
  secondary: string;
  ultCallout: string;
  q: [string, number, string, string];
  e: [string, number, string, string];
  x: [string, number, string, string];
}

const KIT_SPECS: Record<string, RawKitSpec> = {
  breach: {
    uuid: "5f8d3a7f-467b-97f3-062c-13acf203c006",
    archetype: "seismic",
    secondary: "#FACC15",
    ultCallout: "OFF YOUR FEET!",
    q: ["Flashpoint", 2, "Blinding charge fired through solid walls to clear deep Operator angles.", "Pair 0.4s before Duelist entry swing."],
    e: ["Fault Line", 1, "Seismic quake ripping through corridors, concussing every defender in its lane.", "Forces anchors off default chokepoints."],
    x: ["Rolling Thunder", 1, "Cascading tectonic shockwave blasting across the entire bomb site.", "Locks site executes & denies retakes."],
  },
  jett: {
    uuid: "add6443a-41bd-e414-f6ad-e58d267f4e95",
    archetype: "wind",
    secondary: "#E0F2FE",
    ultCallout: "WATCH THIS!",
    q: ["Updraft", 1, "Instant vertical wind burst elevating Jett onto high off-angles.", "Breaks defender crosshair placement."],
    e: ["Tailwind", 1, "High-velocity directional dash clearing space or escaping Operator shots.", "Creates instant 1-way space inside smoke."],
    x: ["Blade Storm", 1, "Five pinpoint throwing knives recharging on every elimination.", "Turns eco rounds into lethal multi-kill swings."],
  },
  sova: {
    uuid: "320b2a48-4d9b-a075-30f1-1f93a9b638fa",
    archetype: "recon",
    secondary: "#7DD3FC",
    ultCallout: "NOWHERE TO RUN!",
    q: ["Shock Bolt", 2, "High-voltage ricochet arrow detonating on impact to punish plant/defuse spots.", "Clears tucked cubbies & delays spike defusal."],
    e: ["Recon Bolt", 1, "Sonar dart pulsing through site geometry to reveal defender crossfires.", "Drives first-contact execute timing."],
    x: ["Hunter's Fury", 1, "Three wall-piercing energy blasts tearing straight across the map.", "Shuts down post-plant chokes from safety."],
  },
  omen: {
    uuid: "8e253930-4c05-31dd-1b6c-968525494517",
    archetype: "shadow",
    secondary: "#C084FC",
    ultCallout: "SCATTER!",
    q: ["Paranoia", 1, "Wall-piercing shadow orb nearsighting and deafening defenders along main lanes.", "Highest-conversion execute initiator combo."],
    e: ["Dark Cover", 2, "Rechargeable hollow shadow spheres denying Operator sightlines.", "Anchors mid-round tempo & one-way traps."],
    x: ["From the Shadows", 1, "Global shadow teleport bypassing defensive setups or retrieving dropped spike.", "Forces instant defender rotations."],
  },
  clove: {
    uuid: "1dbf2edd-4729-0984-3115-daa5eed44993",
    archetype: "shadow",
    secondary: "#F9A8D4",
    ultCallout: "YOU HAD YOUR FUN, MY TURN!",
    q: ["Meddle", 1, "Immortality essence fragment inflicting rapid decay on clustered defenders.", "Pairs with utility damage for instant frags."],
    e: ["Ruse", 2, "Tactical cloud smokes deployable even after elimination.", "Preserves post-plant choke control from death."],
    x: ["Not Dead Yet", 1, "Self-resurrection demanding a frag or assist within the countdown window.", "Flips lost clutch man-disadvantages."],
  },
  astra: {
    uuid: "41fb69c1-4189-7b37-f117-bcaf1e96f1bf",
    archetype: "shadow",
    secondary: "#FDE047",
    ultCallout: "WORLD DIVIDED!",
    q: ["Nova Pulse", 2, "Detonates an Astral Star into a concussive blast disrupting site holds.", "Combo with Gravity Well to trap anchors."],
    e: ["Nebula / Dissipate", 2, "Transforms Stars into smokes or fake-smoke recall windows.", "Global map presence with zero travel time."],
    x: ["Cosmic Divide", 1, "Infinite sound-dampening bulletproof wall slicing the entire map in two.", "Secures uncontested spike plants & splits."],
  },
  kayo: {
    uuid: "601dbbe7-43ce-be57-2a40-4abd24953621",
    archetype: "recon",
    secondary: "#93C5FD",
    ultCallout: "YOU ARE POWERLESS!",
    q: ["FLASH/drive", 2, "Precision pop-flash grenade blinding defenders with minimal reaction time.", "Right-click pop-flash wins opening duels."],
    e: ["ZERO/point", 1, "Suppression blade revealing and disabling enemy abilities through walls.", "Hard-counters Sentinel setups & Operators."],
    x: ["NULL/cmd", 1, "Overloaded radianite core pulsing area-wide suppression and combat stim.", "Guarantees raw aim-duel site hits."],
  },
  fade: {
    uuid: "dade69b4-4f5a-8528-247b-219e5a1facd6",
    archetype: "shadow",
    secondary: "#C4B5FD",
    ultCallout: "FACE YOUR FEAR!",
    q: ["Seize", 1, "Nightmare ink knot tethering and decaying enemies inside its radius.", "Pairs with Raze Paint Shells for lethal traps."],
    e: ["Haunt", 1, "Watchful nightmare eye revealing targets and leaving dark pursuit trails.", "High-elevation roof tosses clear full sites."],
    x: ["Nightfall", 1, "Rolling wave of deafening nightmare energy marking and decaying all defenders.", "Crushes stacked site defenses on contact."],
  },
  raze: {
    uuid: "f94c3b30-42be-e959-889c-5aa313dba261",
    archetype: "seismic",
    secondary: "#FDE047",
    ultCallout: "FIRE IN THE HOLE!",
    q: ["Blast Pack", 2, "Double-satchel aerial momentum launch shattering defender crosshair placement.", "Creates explosive back-site entry space."],
    e: ["Paint Shells", 1, "Cluster grenade clearing tight cubbies and punishing stalled pushes.", "Recharges every 2 eliminations."],
    x: ["Showstopper", 1, "High-explosive rocket launcher deleting clustered retakes in one blast.", "Forces instant defender scatter."],
  },
  neon: {
    uuid: "bb2a4828-46eb-8cd1-e765-15848195d751",
    archetype: "wind",
    secondary: "#67E8F9",
    ultCallout: "OI! I'M PISSED!",
    q: ["Relay Bolt", 2, "Bouncing concussive energy bolt electrifying deep defensive corners.", "Hits behind cover before slide entry."],
    e: ["High Gear", 1, "Supercharged sprint and tactical slide overwhelming static rifle holds.", "Breaks timing on fast split hits."],
    x: ["Overdrive", 1, "Pinpoint high-movement lightning beam with full moving accuracy.", "Dominates chaotic site scrambles."],
  },
  cypher: {
    uuid: "117ed9e3-49f3-6512-3ccf-0cada7e3823b",
    archetype: "recon",
    secondary: "#7DD3FC",
    ultCallout: "WHERE IS EVERYONE HIDING?",
    q: ["Cyber Cage", 2, "Triggerable one-way smoke tunnel emitting audio cues when crossed.", "Shuts down hard site rushes solo."],
    e: ["Spycam", 1, "Stealth surveillance camera tagging attackers with tracking darts.", "Grants zero-risk early round info."],
    x: ["Neural Theft", 1, "Extracts live global positions of all remaining enemies from a fallen body.", "Eliminates fake executes completely."],
  },
  killjoy: {
    uuid: "1e58de9c-4950-5125-93e9-a0aee9f98746",
    archetype: "recon",
    secondary: "#FEF08A",
    ultCallout: "INITIATED!",
    q: ["Alarmbot", 1, "Stealth proximity bot applying double-damage Vulnerable debuff.", "Anchors choke entries with Nanoswarms."],
    e: ["Turret", 1, "180-degree autonomous sentry watching cross-lanes and slowing pushes.", "Free early-contact info & crossfire bait."],
    x: ["Lockdown", 1, "Massive site-wide detention dome forcing defenders completely off site.", "Guarantees free site control or retake."],
  },
  viper: {
    uuid: "707eab51-4836-f488-046a-cda6bf494859",
    archetype: "recon",
    secondary: "#86EFAC",
    ultCallout: "WELCOME TO MY WORLD!",
    q: ["Poison Cloud", 1, "Reusable toxic gas orb decaying enemies pushing through chokepoints.", "Controls orb/choke tempo across the round."],
    e: ["Toxic Screen", 1, "Long-line wall emitter bisecting entire bomb sites on demand.", "Defines pro split-map geometry."],
    x: ["Viper's Pit", 1, "Massive corrosive toxin cloud reducing vision and health to 1 HP.", "Near-unbeatable post-plant clutch fortress."],
  },
  harbor: {
    uuid: "95b78ed7-4637-86d9-7e41-71ba8c293152",
    archetype: "wind",
    secondary: "#67E8F9",
    ultCallout: "TURN THE TIDE!",
    q: ["Cove", 1, "Bulletproof water shield dome securing safe spike plants under fire.", "Guarantees spike down against spam."],
    e: ["High Tide", 1, "Bendable wall of water carving custom sightline blocks across sites.", "Slices multi-angle sniper maps cleanly."],
    x: ["Reckoning", 1, "Rolling geyser pool sweeping across site and concussing rooted defenders.", "Pinpoints hidden anchors instantly."],
  },
  tejo: {
    uuid: "b444168c-4e35-8076-db47-ef9bf368f384",
    archetype: "seismic",
    secondary: "#FDE047",
    ultCallout: "TIME TO DIE!",
    q: ["Special Delivery", 1, "Sticky concussive grenade detonating defenders off tight site angles.", "Forces instant displacement on contact."],
    e: ["Guided Salvo", 2, "Tactical map-targeted twin missile strike flushing default positions.", "Zero line-of-sight required to clear cubbies."],
    x: ["Armageddon", 1, "Cascading airstrike corridor obliterating an entire site lane.", "Total post-plant & retake denial."],
  },
  vyse: {
    uuid: "efba5359-4016-a1e5-7626-b1ae76895940",
    archetype: "recon",
    secondary: "#E9D5FF",
    ultCallout: "ADAPT OR DIE!",
    q: ["Shear", 1, "Hidden liquid-metal trap wall isolating the entry duelist from teammates.", "Turns 5-man hits into isolated 1v2s."],
    e: ["Arc Rose", 1, "Wall-mounted reusable flash blooming through solid geometry.", "Info + pop-flash across defensive chokes."],
    x: ["Steel Garden", 1, "Erupting field of metal thorns jamming all enemy primary rifles.", "Wins site retakes with instant weapon advantage."],
  },
  gekko: {
    uuid: "e370fa57-4757-3604-3648-499e1f642d3f",
    archetype: "recon",
    secondary: "#D9F99D",
    ultCallout: "IT'S ALL YOU, LIL HOMIE!",
    q: ["Wingman", 1, "Autonomous buddy planting or defusing the spike while Gekko holds rifles.", "Creates unfair 5-gun plant pressure."],
    e: ["Dizzy", 1, "Soaring plasma flash blinding every visible defender and reclaimable.", "Repeatable info-flash every 10s."],
    x: ["Thrash", 1, "Steerable creature lunging to detain clustered anchors, usable twice.", "Breaks double-anchor site setups."],
  },
  brimstone: {
    uuid: "9f0d8ba9-4140-b941-57d3-a7ad57c6b417",
    archetype: "seismic",
    secondary: "#FDBA74",
    ultCallout: "OPEN UP THE SKY!",
    q: ["Incendiary", 1, "Bouncing molotov grenade locking down spike defusal for 7+ seconds.", "Gold-standard post-plant stall tool."],
    e: ["Sky Smoke", 3, "Triple tactical map-dropped smokes sealing every execute angle simultaneously.", "Longest-duration opaque smokes in VCT."],
    x: ["Orbital Strike", 1, "Massive satellite laser beam vaporizing entire bomb sites.", "Instant retake or defuse killer."],
  },
  chamber: {
    uuid: "22697a3d-45bf-8dd7-4fec-84a9e28c69d7",
    archetype: "recon",
    secondary: "#FDE68A",
    ultCallout: "YOU WANT TO PLAY? LET'S PLAY!",
    q: ["Headhunter", 8, "Heavy scoped pistol delivering lethal long-range taps on eco rounds.", "Preserves full-buy firepower at low credits."],
    e: ["Rendezvous", 1, "Instant teleport anchor enabling untradeable aggressive off-angle peeks.", "Forces heavy utility investment to clear."],
    x: ["Tour De Force", 1, "Custom high-speed Operator creating a lingering slow field on kill.", "Shuts down fast pushes single-handedly."],
  },
  yoru: {
    uuid: "7f94d92c-4234-0a36-9646-3a87eb8b5c89",
    archetype: "shadow",
    secondary: "#93C5FD",
    ultCallout: "WHO'S NEXT?",
    q: ["Blindside", 2, "High-speed bounce flash popping cleanly around sharp angles.", "Lethal combo with Gatecrash teleport."],
    e: ["Gatecrash", 2, "Rift tether enabling instant cross-map lurks or flash-TP entries.", "Forces constant flank paranoia."],
    x: ["Dimensional Drift", 1, "Invulnerable invisible recon phase scouting entire enemy setups.", "Zero-risk full-site intel + flash outplay."],
  },
  skye: {
    uuid: "6f2a04ca-43e0-be17-7f36-b3908627744d",
    archetype: "wind",
    secondary: "#6EE7B7",
    ultCallout: "SEEK THEM OUT!",
    q: ["Trailblazer", 1, "Steerable Tasmanian tiger scouting corners and concussing anchors.", "Clears close shotgun/smg angles safely."],
    e: ["Guiding Light", 2, "Guided hawk flash emitting audio confirmation whenever enemies are blinded.", "Dual info + blind entry engine."],
    x: ["Seekers", 1, "Three tracking tendrils hunting down the nearest defenders and nearsighting them.", "Locks down chaotic late-round clutches."],
  },
  iso: {
    uuid: "0e38b510-41a8-5780-5e8f-568b2a4f2d6c",
    archetype: "shadow",
    secondary: "#C4B5FD",
    ultCallout: "IT'S YOU AND ME!",
    q: ["Undercut", 2, "Wall-piercing molecular bolt applying Fragile double-damage.", "Pairs with aggressive swing timing."],
    e: ["Double Tap", 2, "Absorptive energy shield negating the first Operator shot or headshot.", "Hard-counters defensive Operators."],
    x: ["Kill Contract", 1, "Pulls a targeted defender into a pure 1v1 dimensional arena.", "Removes the enemy Operator from the site."],
  },
  deadlock: {
    uuid: "cc8b64c8-4b25-4ff9-6e7f-37b4da43d235",
    archetype: "recon",
    secondary: "#CBD5E1",
    ultCallout: "MY TERRITORY, MY RULES!",
    q: ["Sonic Sensor", 2, "Sound-triggered concussive trap punishing fast site floods.", "Stops noisy dive comps cold."],
    e: ["Barrier Mesh", 1, "Translucent X-shaped forcefield blocking movement while allowing sight.", "Splits attacking squads cleanly."],
    x: ["Annihilation", 1, "Nanowire cocoon reeling a captured target along a lethal path.", "Guaranteed clutch pick if left unbroken."],
  },
  sage: {
    uuid: "569fdd95-4d10-43ab-ca70-79becc718b46",
    archetype: "recon",
    secondary: "#6EE7B7",
    ultCallout: "YOUR DUTY IS NOT OVER!",
    q: ["Slow Orb", 2, "Crystalline floor field halting rushes and adding loud footsteps.", "Stalls fast hits for team rotations."],
    e: ["Healing Orb", 1, "Restores squad health mid-round to preserve rifle advantage.", "Sustains aggressive entry players."],
    x: ["Resurrection", 1, "Revives a fallen teammate to swing round man-advantage immediately.", "Turns 3v4 clutches into 4v4 holds."],
  },
  phoenix: {
    uuid: "eb93336a-449b-9c1b-0a54-a891f7921d69",
    archetype: "seismic",
    secondary: "#FDE047",
    ultCallout: "JOKE'S OVER, YOU'RE DEAD!",
    q: ["Curveball", 2, "Snappy curving flashbang dominating tight close-range corners.", "Near-undodgeable entry pop-flash."],
    e: ["Hot Hands", 1, "Fireball clearing corners while healing Phoenix inside the flames.", "Dual flush + self-sustain tool."],
    x: ["Run It Back", 1, "Zero-risk respawning entry clone clearing an entire site freely.", "Ultimate first-contact space creator."],
  },
  reyna: {
    uuid: "a3bfb853-43b2-7238-a4f1-ad90e9e46bcc",
    archetype: "shadow",
    secondary: "#F0ABFC",
    ultCallout: "THE HUNT BEGINS!",
    q: ["Devour", 2, "Rapid overheal triggered immediately after an elimination.", "Resets duel HP for chain kills."],
    e: ["Dismiss", 2, "Intangible shadow escape avoiding instant trade-frags.", "Enables untradeable aggressive peeks."],
    x: ["Empress", 1, "Frenzy combat stim with auto-heal and invisible Dismiss chains.", "Peak snowball clutch engine."],
  },
  waylay: {
    uuid: "df1cb487-4902-002e-5c17-d28e83e78588",
    archetype: "wind",
    secondary: "#FBCFE8",
    ultCallout: "LIGHT IT UP!",
    q: ["Saturate", 1, "Prismatic light cluster hindering defenders caught inside the flash zone.", "Slows site anchor counter-strafe."],
    e: ["Lightspeed", 1, "Double-dash prismatic surge cutting straight across contested space.", "Breaks Operator timing on entry."],
    x: ["Convergent Paths", 1, "Massive radiant beam wave expanding across the site and hindering all anchors.", "Opens wide-angle multi-man executes."],
  },
};

export function resolveAgentStageKit(agentName?: string | null): AgentStageKit {
  const cat = resolveAgentCatalog(agentName);
  const spec = KIT_SPECS[cat.key] || KIT_SPECS.jett;
  const base = `https://media.valorant-api.com/agents/${spec.uuid}`;

  return {
    agentKey: cat.key,
    agentName: cat.name,
    role: cat.role,
    archetype: spec.archetype,
    accent: cat.accent,
    secondaryAccent: spec.secondary,
    ultCallout: spec.ultCallout,
    faceCard: cat.faceCard,
    fullPortrait: cat.fullPortrait,
    backgroundUrl: `${base}/background.png`,
    abilities: [
      {
        key: "Q",
        name: spec.q[0],
        slot: "ability1",
        icon: `${base}/abilities/ability1/displayicon.png`,
        charges: spec.q[1],
        desc: spec.q[2],
        tacticalNote: spec.q[3],
      },
      {
        key: "E",
        name: spec.e[0],
        slot: "ability2",
        icon: `${base}/abilities/ability2/displayicon.png`,
        charges: spec.e[1],
        desc: spec.e[2],
        tacticalNote: spec.e[3],
      },
      {
        key: "X",
        name: spec.x[0],
        slot: "ultimate",
        icon: `${base}/abilities/ultimate/displayicon.png`,
        charges: spec.x[1],
        desc: spec.x[2],
        tacticalNote: spec.x[3],
      },
    ],
  };
}