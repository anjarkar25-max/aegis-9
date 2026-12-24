export interface TeamAtmosphere {
  name: string;
  accent: string;
  accentRgb: string;
  secondary: string;
  badgeText: string;
}

const FRANCHISE_THEMES: Array<{ match: string; theme: TeamAtmosphere }> = [
  { match: "cloud9", theme: { name: "Cloud9", accent: "#00AEEF", accentRgb: "0, 174, 239", secondary: "#38BDF8", badgeText: "#7EE0FF" } },
  { match: "sentinels", theme: { name: "Sentinels", accent: "#FF2A42", accentRgb: "255, 42, 66", secondary: "#FB7185", badgeText: "#FDA4AF" } },
  { match: "g2", theme: { name: "G2 Esports", accent: "#E11D48", accentRgb: "225, 29, 72", secondary: "#F43F5E", badgeText: "#FDA4AF" } },
  { match: "mibr", theme: { name: "MIBR", accent: "#10B981", accentRgb: "16, 185, 129", secondary: "#FBBF24", badgeText: "#6EE7B7" } },
  { match: "nrg", theme: { name: "NRG", accent: "#F97316", accentRgb: "249, 115, 22", secondary: "#FB923C", badgeText: "#FDBA74" } },
  { match: "furia", theme: { name: "FURIA", accent: "#A855F7", accentRgb: "168, 85, 247", secondary: "#C084FC", badgeText: "#E9D5FF" } },
  { match: "leviatan", theme: { name: "Leviatan", accent: "#38BDF8", accentRgb: "56, 189, 248", secondary: "#F59E0B", badgeText: "#BAE6FD" } },
  { match: "evil geniuses", theme: { name: "Evil Geniuses", accent: "#6366F1", accentRgb: "99, 102, 241", secondary: "#818CF8", badgeText: "#C7D2FE" } },
  { match: "100 thieves", theme: { name: "100 Thieves", accent: "#EF4444", accentRgb: "239, 68, 68", secondary: "#F87171", badgeText: "#FCA5A5" } },
  { match: "loud", theme: { name: "LOUD", accent: "#22C55E", accentRgb: "34, 197, 94", secondary: "#4ADE80", badgeText: "#86EFAC" } },
  { match: "kru", theme: { name: "KRU", accent: "#EC4899", accentRgb: "236, 72, 153", secondary: "#F472B6", badgeText: "#FBCFE8" } },
  { match: "2game", theme: { name: "2GAME", accent: "#F59E0B", accentRgb: "245, 158, 11", secondary: "#FBBF24", badgeText: "#FDE68A" } },
];

const DEFAULT_THEME: TeamAtmosphere = {
  name: "STRATOS",
  accent: "#00AEEF",
  accentRgb: "0, 174, 239",
  secondary: "#38BDF8",
  badgeText: "#7EE0FF",
};

export function resolveTeamAtmosphere(teamName: string | null | undefined): TeamAtmosphere {
  const clean = (teamName || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (!clean) return DEFAULT_THEME;
  const hit = FRANCHISE_THEMES.find((entry) => clean.includes(entry.match));
  return hit ? hit.theme : DEFAULT_THEME;
}

export function applyTeamAtmosphere(teamName: string | null | undefined): TeamAtmosphere {
  const theme = resolveTeamAtmosphere(teamName);
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    root.style.setProperty("--team-accent", theme.accent);
    root.style.setProperty("--team-accent-rgb", theme.accentRgb);
    root.style.setProperty("--team-secondary", theme.secondary);
    root.style.setProperty("--team-badge-text", theme.badgeText);
  }
  return theme;
}