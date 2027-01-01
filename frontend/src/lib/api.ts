const configuredApiBase = process.env.NEXT_PUBLIC_API_BASE?.trim();
export const API_BASE_URL = (configuredApiBase || "http://127.0.0.1:8001").replace(/\/+$/, "");

let lastApiLatencyMs: number | null = null;

export function getLastApiLatencyMs(): number | null {
  return lastApiLatencyMs;
}

export type SideFilter = "all" | "attack" | "defense";
export type EconomyTier = "all" | "full" | "half" | "force" | "eco";
export type ClockBucket = "all" | "early" | "mid" | "late";
export type ActiveClockBucket = Exclude<ClockBucket, "all">;
export type ConfidenceLabel = "high" | "medium" | "low_sample";
export type PlacementConfidence =
  | "confirmed_placement"
  | "cast_origin"
  | "aim_inferred";

export interface TeamsResponse {
  teams: string[];
}

export interface SeriesRecord {
  series_id: string;
  teams: string;
  event: string | null;
  stage: string | null;
  scheduled_start: string | null;
  is_cloud9: number;
  is_cloud9_gc: number;
  ingested_at: string;
}

export interface SeriesResponse {
  series: SeriesRecord[];
}

export interface MapInfo {
  name: string;
  xMultiplier: number;
  yMultiplier: number;
  xScalarToAdd: number;
  yScalarToAdd: number;
  display_image_url: string;
}

export interface MapsResponse {
  maps: MapInfo[];
}

export interface RoundEvidence {
  series_id: string;
  map_name: string;
  round_number: number;
  kills_in_round?: number;
  sniper_kills_in_round?: number;
}

export interface SampleSize {
  rounds: number;
  matches: number;
}

export interface SampleRigor {
  sample_rounds: number;
  sample_matches: number;
  single_match_spike: boolean;
  confidence_label: ConfidenceLabel;
  small_sample_warning: boolean;
}

export interface WeaponSplit {
  weapon: string;
  kills: number;
  deaths: number;
  kill_death_ratio: number | null;
  kill_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface OpeningDuels {
  opening_kills: number;
  opening_deaths: number;
  duel_rounds: number;
  win_rate: number | null;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface SniperRates {
  sniper_kills: number;
  sniper_deaths: number;
  kill_death_ratio: number | null;
  kill_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface SpatialCluster {
  map_name: string;
  center: { u: number; v: number };
  sample_count: number;
  cluster_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  cluster_matches: number;
  single_match_spike: boolean;
  confidence_label: ConfidenceLabel;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
  weapon_name?: string;
  placement_confidence?: PlacementConfidence;
  radius_uv?: number;
  round_win_rate?: number | null;
  round_wins?: number | null;
  callout?: string;
  region?: string;
  super_region?: string;
  site?: string;
}

export interface SightlineVector {
  killer_team?: string | null;
  killer_u: number;
  killer_v: number;
  victim_u: number;
  victim_v: number;
  weapon_name: string | null;
  is_sniper?: boolean;
  callout?: string;
  killer: string;
  victim: string;
  series_id: string;
  map_name: string;
  round_number: number;
}

export interface SiteBiasEntry {
  site: string;
  events: number;
  share: number;
}

export interface OperatorProfile extends SampleRigor {
  team: string;
  filters: {
    player: string | null;
    map_name: string | null;
    side: SideFilter;
    economy_tier: EconomyTier;
    clock_bucket: ClockBucket;
  };
  sample_size: SampleSize;
  weapon_splits: WeaponSplit[];
  opening_duels: OpeningDuels;
  sniper_rates: SniperRates;
  danger_zones: SpatialCluster[];
  site_bias?: SiteBiasEntry[];
  sightline_vectors: SightlineVector[];
  evidence_rounds: RoundEvidence[];
}

export interface UtilityPoint {
  u: number;
  v: number;
  placement_confidence: PlacementConfidence;
  agent: string | null;
  ability_name: string;
  player: string;
  series_id: string;
  map_name: string;
  round_number: number;
  clock_seconds: number | null;
}

export interface AimVector {
  x: number | null;
  y: number | null;
  z: number | null;
}

export interface CastToAimVector {
  origin: { u: number | null; v: number | null };
  aim_vector: AimVector | null;
  orientation: Record<string, number> | null;
  placement_confidence: PlacementConfidence;
  series_id: string;
  map_name: string;
  round_number: number;
}

export interface PlacementMetric {
  placement_confidence: PlacementConfidence;
  casts: number;
  cast_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface CadenceMetric {
  casts: number;
  cast_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
}

export interface TimingMetric {
  casts: number;
  cast_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface TimingGap {
  duration_seconds: number;
  from_clock_seconds: number;
  to_clock_seconds: number;
  series_id: string;
  map_name: string;
  round_number: number;
}

export interface UtilityProfile extends SampleRigor {
  team: string;
  filters: {
    map_name: string | null;
    side: SideFilter;
    agent: string | null;
    ability_name: string | null;
  };
  sample_size: SampleSize;
  cast_count: number;
  placement_confidence_counts: Record<PlacementConfidence, number>;
  placement_confidence_metrics: PlacementMetric[];
  minimap_points: UtilityPoint[];
  cast_to_aim_vectors: CastToAimVector[];
  spatial_clusters: SpatialCluster[];
  timing_consistency: {
    median_round_clock_seconds: number | null;
    iqr_spread_seconds: number | null;
    cadence: Record<ActiveClockBucket, CadenceMetric>;
    gap_exceeded_casts: number;
    gap_exceeded_metric: TimingMetric;
    exploitable_timing_gaps: TimingGap[];
    exploitable_timing_gap_metric: {
      gaps: number;
      gap_rounds: number;
      sample_rounds: number;
      sample_matches: number;
      small_sample_warning: boolean;
      evidence_rounds: RoundEvidence[];
    };
    gap_threshold_seconds: number | null;
    sample_rounds: number;
    sample_matches: number;
    small_sample_warning: boolean;
  };
  evidence_rounds: RoundEvidence[];
}

export interface MetricSummary {
  numerator: number;
  denominator_rounds: number;
  k_over_n_rounds: string;
  sample_rounds: number;
  sample_matches: number;
  single_match_spike: boolean;
  confidence_label: ConfidenceLabel;
  small_sample_warning: boolean;
}

export interface OperatorThreat {
  player: string;
  sniper_kills: number;
  kill_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface UtilityHabit {
  agent: string | null;
  ability_name: string;
  casts: number;
  cast_rounds: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface EconomyVulnerability {
  economy_tier: EconomyTier | "unknown";
  rounds_won: number;
  rounds_played: number;
  rounds_decided: number;
  win_rate: number | null;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds: RoundEvidence[];
}

export interface CounterStrat {
  recommendation: string;
  supporting_stat: MetricSummary;
  evidence_rounds: RoundEvidence[];
  invalidation_condition: string;
}

export interface CoachBrief extends SampleRigor {
  team: string;
  map_name: string;
  sample_size: SampleSize;
  top_operator_threats: OperatorThreat[];
  top_utility_habits: UtilityHabit[];
  utility_timing_gaps: TimingGap[];
  economy_vulnerabilities: EconomyVulnerability[];
  counter_strats: CounterStrat[];
  evidence_rounds: RoundEvidence[];
}

export interface FeaturedMatchup {
  map_name: string;
  attack_team: string;
  defense_team: string;
  rounds: number;
  matches: number;
  attack_wins: number;
  attack_win_rate: number | null;
}

export interface FeaturedMatchupsResponse {
  matchups: FeaturedMatchup[];
}

export interface CollisionZone {
  callout: string;
  site: string;
  source: "sniper_danger_zone" | "defensive_hold";
  weapon_name: string;
  center: { u: number; v: number };
  radius_uv: number;
  risk_score: number;
  defense_kills: number;
  defense_win_rate: number | null;
  attack_engagements: number;
  attack_opening_duels: number;
  attack_utility_nearby: number;
  counter_call: string;
  evidence_rounds: RoundEvidence[];
}

export interface ExploitLane {
  site: string;
  label: string;
  center: { u: number; v: number };
  exploit_score: number;
  defense_utility_casts: number;
  defense_utility_share: number;
  defense_sniper_kills: number;
  attack_kill_share: number;
  recommendation: string;
  evidence_rounds: RoundEvidence[];
}

export interface WinRateBucket {
  wins: number;
  rounds: number;
  matches: number;
  win_rate: number | null;
  evidence_rounds: RoundEvidence[];
}

export interface WinRateSwing {
  id: string;
  title: string;
  target_team: string;
  positive_label: string;
  negative_label: string;
  positive: WinRateBucket;
  negative: WinRateBucket;
  delta_pp: number | null;
}

export interface StrikeWindow {
  window: string;
  start_seconds: number;
  end_seconds: number | null;
  defense_utility_casts: number;
  attack_kills: number;
  defense_kills: number;
  is_optimal_strike: boolean;
}

export interface MatchupCollision extends SampleRigor {
  attack_team: string;
  defense_team: string;
  map_name: string;
  economy_tier: EconomyTier;
  attack_sample: SampleSize;
  defense_sample: SampleSize;
  head_to_head: {
    rounds_played: number;
    matches: number;
    attack_wins: number;
    defense_wins: number;
    attack_win_rate: number | null;
    avg_loadout_diff: number | null;
    evidence_rounds: RoundEvidence[];
  };
  collision_zones: CollisionZone[];
  exploit_lanes: ExploitLane[];
  win_rate_swings: WinRateSwing[];
  strike_windows: StrikeWindow[];
  early_disruption_rounds: number;
}

export interface EconomySetupEvent {
  type: "economy_setup";
  clock_seconds: number;
  occurred_at: string | null;
  attacking_team: string | null;
  defending_team: string | null;
  attack_economy_tier: string;
  defense_economy_tier: string;
}

export interface AbilityCastReplayEvent {
  type: "ability_cast";
  clock_seconds: number | null;
  occurred_at: string | null;
  team: string | null;
  player: string;
  agent: string | null;
  ability_name: string;
  position: { u: number | null; v: number | null };
  world_z?: number | null;
  placement_confidence: PlacementConfidence;
  aim_vector: AimVector;
  gap_exceeded: boolean;
}

export interface KillReplayEvent {
  is_sniper?: boolean;
  type: "kill";
  clock_seconds: number | null;
  occurred_at: string | null;
  killer: string;
  victim: string;
  killer_team: string | null;
  victim_team: string | null;
  weapon_name: string | null;
  is_opening_duel: boolean;
  kill_index?: number;
  callout?: string | null;
  sightline: {
    killer_u: number | null;
    killer_v: number | null;
    victim_u: number | null;
    victim_v: number | null;
  };
}

export interface RoundOutcomeEvent {
  type: "round_outcome";
  clock_seconds: number;
  winner: string | null;
}

export interface SpikePlantReplayEvent {
  type: "spike_plant";
  clock_seconds: number;
  occurred_at?: string | null;
  player?: string | null;
  position: { u: number | null; v: number | null };
}

export type ReplayEvent =
  | EconomySetupEvent
  | AbilityCastReplayEvent
  | KillReplayEvent
  | RoundOutcomeEvent
  | SpikePlantReplayEvent;

export interface RoundReplay {
  series_id: string;
  map_name: string;
  round_number: number;
  player_agents?: Record<string, string>;
  rosters?: { attack: string[]; defense: string[] };
  playback: { fps: 60; coordinate_space: "calibrated_minimap_uv"; timing_mode?: string; auto_cue_seconds?: number };
  timeline: ReplayEvent[];
}

export interface CopilotMetrics {
  casts?: number;
  cast_rounds?: number;
  sniper_kills?: number;
  sniper_deaths?: number;
  kill_death_ratio?: number | null;
  kill_rounds?: number;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
  evidence_rounds?: RoundEvidence[];
}

export interface CopilotResponse extends SampleRigor {
  status: "answered" | "unsupported";
  query_type:
    | "top_operator_player"
    | "early_utility"
    | "mid_utility"
    | "late_utility"
    | "sniper_tendencies"
    | null;
  question: string;
  answer: string;
  top_player?: OperatorThreat | null;
  metrics?: CopilotMetrics;
  evidence_rounds: RoundEvidence[];
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Accept: "application/json", ...init?.headers },
    });
  } catch {
    throw new Error(`Cannot reach STRATOS API at ${API_BASE_URL}`);
  }

  const timingHeader = response.headers.get("X-Process-Time-Ms");
  if (timingHeader) {
    const parsed = Number.parseFloat(timingHeader);
    if (Number.isFinite(parsed)) lastApiLatencyMs = parsed;
  }

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // Keep the HTTP status when the server does not return a JSON error body.
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export function getTeams(): Promise<TeamsResponse> {
  return requestJson("/api/teams");
}

export function getSeries(team?: string): Promise<SeriesResponse> {
  const query = team ? `?team=${encodeURIComponent(team)}` : "";
  return requestJson(`/api/series${query}`);
}

export function getMaps(): Promise<MapsResponse> {
  return requestJson("/api/maps");
}

export function getOperatorProfile(params: {
  team: string;
  map_name: string;
  side: SideFilter;
  economy_tier: EconomyTier;
  clock_bucket: ClockBucket;
}): Promise<OperatorProfile> {
  const query = new URLSearchParams(params);
  return requestJson(`/api/analytics/operator?${query.toString()}`);
}

export function getUtilityProfile(params: {
  team: string;
  map_name: string;
  side: SideFilter;
}): Promise<UtilityProfile> {
  const query = new URLSearchParams(params);
  return requestJson(`/api/analytics/utility?${query.toString()}`);
}

export function getFeaturedMatchups(limit = 12): Promise<FeaturedMatchupsResponse> {
  return requestJson(`/api/matchups/featured?limit=${limit}`);
}

export function getMatchupCollision(params: {
  attack_team: string;
  defense_team: string;
  map_name: string;
  economy_tier: EconomyTier;
}): Promise<MatchupCollision> {
  const query = new URLSearchParams(params);
  return requestJson(`/api/analytics/matchup?${query.toString()}`);
}

export function getRoundReplay(evidence: RoundEvidence): Promise<RoundReplay> {
  const seriesId = encodeURIComponent(evidence.series_id);
  const mapName = encodeURIComponent(evidence.map_name);
  return requestJson(
    `/api/replay/${seriesId}/${mapName}/${evidence.round_number}`,
  );
}

export function getCoachBrief(
  team: string,
  mapName: string,
): Promise<CoachBrief> {
  return requestJson(
    `/api/brief/${encodeURIComponent(team)}/${encodeURIComponent(mapName)}`,
  );
}

export function postCopilotQuery(payload: {
  question: string;
  team: string;
  map_name: string;
}): Promise<CopilotResponse> {
  return requestJson("/api/copilot/query", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export interface RiotAbilityAsset {
  name: string;
  agent: string;
  slot: string;
  display_icon: string;
}

export type AgentAsset = RiotAgentAsset;
export interface RiotAgentAsset {
  bust_portrait?: string | null;
  name: string;
  slug: string;
  display_icon: string;
  full_portrait: string;
  killfeed_portrait: string;
  role: string;
  role_icon: string;
  accent_color: string;
  abilities: RiotAbilityAsset[];
}

export interface RiotWeaponAsset {
  name: string;
  slug: string;
  category: string;
  display_icon: string;
  kill_stream_icon: string;
}

export interface RiotMapAsset {
  name: string;
  slug: string;
  splash: string;
  list_view_icon: string;
  display_icon: string;
}

export interface RiotAssetBundle {
  ready: boolean;
  counts: {
    agents: number;
    abilities: number;
    weapons: number;
    maps: number;
  };
  agents: Record<string, RiotAgentAsset>;
  abilities: Record<string, RiotAbilityAsset>;
  weapons: Record<string, RiotWeaponAsset>;
  maps: Record<string, RiotMapAsset>;
}

export function getRiotAssets(): Promise<RiotAssetBundle> {
  return requestJson("/api/assets");
}

export interface AICoachResponse {
  status: "answered";
  engine: string;
  grounded: boolean;
  question: string;
  headline: string;
  answer: string;
  bullets: string[];
  voice_summary: string;
  sample_rounds: number;
  sample_matches: number;
  confidence_label: ConfidenceLabel;
  single_match_spike: boolean;
  evidence_rounds: RoundEvidence[];
  verification?: VerificationAudit;
}

export interface VerificationClaim {
  category: "player" | "weapon" | "coordinate" | "stat";
  value: string;
  status: "verified" | "stripped";
  source: string;
}

export interface VerificationAudit {
  status: "verified" | "sanitized" | "no_claims";
  verified_count: number;
  stripped_count: number;
  total_claims: number;
  evidence_rounds_count: number;
  scope_label: string;
  claims: VerificationClaim[];
  sanitized_text: string;
  sanitized_extra_texts?: string[];
  audit_note?: string;
}

export interface TimeoutBriefResponse {
  team: string;
  opponent: string;
  map_name: string;
  op_carrier: string | null;
  top_weapon: string | null;
  op_kills: number;
  is_op_threat: boolean;
  opp_rounds: number;
  team_rounds: number;
  smoke_u: number | null;
  smoke_v: number | null;
  smoke_coordinate_source: string | null;
  lull_window: string | null;
  lull_duration: number | null;
  lull_sample_round?: RoundEvidence | null;
  indexed_utility_corpus: number;
  timed_utility_casts: number;
  gap_exceeded_utility_casts: number;
  evidence_rounds: RoundEvidence[];
  igl_script: string;
  steps: string[];
  engine: string;
  gemini_live: boolean;
  verification?: VerificationAudit;
}

export interface RoundBeat {
  clock_seconds: number;
  label: string;
  commentary: string;
}

export interface RoundExplanation {
  engine: string;
  grounded: boolean;
  series_id: string;
  map_name: string;
  round_number: number;
  headline: string;
  turning_point: string;
  tactical_takeaway: string;
  beats: RoundBeat[];
}

export function postAICoach(payload: {
  question: string;
  team: string;
  map_name: string;
  side?: SideFilter;
  economy_tier?: EconomyTier;
  opponent_team?: string | null;
}): Promise<AICoachResponse> {
  return requestJson("/api/ai/coach", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function postExplainRound(payload: {
  series_id: string;
  map_name: string;
  round_number: number;
}): Promise<RoundExplanation> {
  return requestJson("/api/ai/explain-round", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export interface PlayerRadar {
  fragging: number;
  sniper: number;
  opening: number;
  utility: number;
  survival: number;
}

export interface PlayerRadarAxes {
  fragger: number;
  sniper: number;
  opener: number;
  survival: number;
  utility_tempo: number;
  clutch_trade: number;
}

export interface PlayerAgentStat {
  agent: string;
  kills: number;
  deaths: number;
  kd: number;
  opening_kills: number;
  sniper_kills: number;
  utility_casts_per_round: number;
  rounds_played: number;
  top_map: string | null;
  observed?: Partial<Omit<PlayerAgentStat, "agent" | "observed" | "projection" | "sample">>;
  projection?: { applied: boolean; method?: string; [key: string]: unknown };
  sample?: { rounds: number; matches: number; small_sample_warning: boolean };
}

export interface PlayerAbilityTiming {
  early_pct: number;
  mid_pct: number;
  late_pct: number;
  total_casts: number;
  estimated_total_casts?: number | null;
  display_total_casts?: number | null;
  timed_casts?: number;
  untimed_casts?: number;
  gap_exceeded_casts?: number;
  sample_count?: number;
  small_sample_warning?: boolean;
  ability_name?: string;
  archetype?: string;
  timing_estimated?: boolean;
  timing_source?: string;
  observed_pct?: { early: number; mid: number; late: number };
  counter_callout?: string;
}

export interface PlayerAbilityIntel {
  agent: string;
  Q?: PlayerAbilityTiming;
  E?: PlayerAbilityTiming;
  X?: PlayerAbilityTiming;
  total_casts: number;
  timed_casts?: number;
  counter_callout: string;
  sample?: { rounds: number; matches: number; small_sample_warning: boolean };
}

export interface PlayerDnaProfile {
  tags: string[];
  comfort_map: string | null;
  deadliest_zone: string | null;
  deadliest_zone_status?: string;
  duel_win_rate: number | null;
  role: string | null;
  is_op_threat: boolean;
  deadliest_zone_sample_count?: number;
  sample_counts?: {
    rounds: number;
    matches: number;
    small_sample_warning: boolean;
    [key: string]: unknown;
  };
  clutch_trade_available?: boolean;
}

export interface PlayerCinemaReel {
  series_id: string;
  game_id: string;
  map_name: string;
  round_number: number;
  impact_tag: "OP MULTI-KILL" | "ENTRY FIRST BLOOD" | "CLUTCH" | "UTIL EXECUTE" | "MULTI-KILL" | string;
  kill_count: number;
  weapon_name: string | null;
  weapon_source?: string;
  tactical_subtitle?: string | null;
  clock_str: string | null;
  clock_source?: string | null;
  highlight_note: string;
  sample?: { rounds: number; matches: number; small_sample_warning: boolean };
  clutch_verified?: boolean;
}

export interface PlayerDossier {
  player: string;
  team: string;
  primary_agent: string | null;
  agents_played: string[];
  signature_weapon: string | null;
  kills: number;
  deaths: number;
  kd: number;
  sniper_kills: number;
  opening_kills: number;
  utility_casts: number;
  rounds_active: number;
  matches_played: number;
  top_maps: Array<{ map_name: string; kills: number }>;
  highlight_rounds: RoundEvidence[];
  radar: PlayerRadar;
  agent_pool?: string[];
  agents?: string[];
  agent_stats?: PlayerAgentStat[];
  ability_intel?: PlayerAbilityIntel[];
  dna_profile?: PlayerDnaProfile;
  radar_axes?: PlayerRadarAxes;
  radar_axes_samples?: Record<string, { rounds: number; matches: number; small_sample_warning: boolean }>;
  radar_axes_provenance?: Record<string, string>;
  cinema_reels?: PlayerCinemaReel[];
  rounds_played?: number;
  maps_played?: number;
}

export interface PlayersProfileResponse {
  team_filter: string;
  map_filter: string;
  count: number;
  players: PlayerDossier[];
}

export interface BacktestGame {
  series_id: string;
  game_id: string;
  opponent: string | null;
  scheduled_start: string | null;
  event: string | null;
}

export interface BacktestOption {
  team: string;
  map_name: string;
  games_count: number;
}

export interface BacktestMetricModel {
  hits: number;
  total: number;
  accuracy_pct: number | null;
  lift_pct: number | null;
  sample_rounds: number;
  sample_matches: number;
  small_sample_warning: boolean;
}

export interface BacktestMetric {
  recency_model: BacktestMetricModel;
  naive_baseline: BacktestMetricModel;
  label?: string;
  top_k?: number;
}

export interface BacktestHabitShift {
  kind: string;
  habit: string;
  older_count: number;
  recent_count: number;
  older_share_pct: number;
  recent_share_pct: number;
  delta_pct_points: number;
  older_recency_weight: number;
  recent_recency_weight: number;
}

export interface BacktestRoundVerdict {
  task: "kill_zones" | "early_utility_zones";
  round_number: number;
  side: "attack" | "defense" | "unknown";
  predicted_zones: { recency_model: string[]; naive_baseline: string[] };
  prediction_source?: { recency_model: string; naive_baseline: string };
  actual_zone: string;
  actual_player: string | null;
  actual_weapon: string | null;
  actual_ability?: string | null;
  recency_hit: boolean;
  naive_hit: boolean;
  actual_macro_sector?: string | null;
  predicted_macro_sectors?: { recency_model: string[]; naive_baseline: string[] };
  macro_sector_hit?: { recency_model: boolean | null; naive_baseline: boolean | null };
}

export interface BacktestResponse {
  status: "ok" | "insufficient_history";
  team: string;
  map_name: string;
  half_life_days: number;
  held_out_game: BacktestGame | null;
  held_out_match: (BacktestGame & {
    training_games_count: number;
    training_rounds_count: number;
    held_out_rounds_count: number;
  }) | null;
  training_games: BacktestGame[];
  metrics: {
    kill_zones: BacktestMetric;
    early_utility_zones: BacktestMetric;
    macro_sector: BacktestMetric;
    combined: BacktestMetric;
  };
  predicted_hotspots: {
    kill_zones: Array<{ zone: string; recency_share_pct: number | null; naive_share_pct: number | null }>;
    early_utility_zones: Array<{ zone: string; recency_share_pct: number | null; naive_share_pct: number | null }>;
  };
  habit_shifts: {
    rising: BacktestHabitShift[];
    dropped: BacktestHabitShift[];
    split: { older_games: number; recent_games: number };
  };
  round_verdicts: BacktestRoundVerdict[];
  available_backtests: BacktestOption[];
  reason?: string;
}

export type FogClockWindow = "early" | "mid" | "late" | "all";

export interface FogZoneEvidence {
  series_id: string;
  map_name: string;
  round_number: number;
}

export interface FogPlayerEvidence {
  player: string;
  agent: string | null;
  count: number;
}

export interface FogPredictedZone {
  zone: string;
  u: number;
  v: number;
  probability_pct: number;
  raw_probability_pct: number;
  matched_rounds: number;
  top_players: FogPlayerEvidence[];
  evidence_rounds: FogZoneEvidence[];
}

export interface FogHotZone {
  zone: string;
  u: number;
  v: number;
  round_count: number;
}

export interface FogOfWarResponse {
  status: "ok" | "sparse" | "no_matches";
  team: string;
  map_name: string;
  side: SideFilter;
  clock_window: FogClockWindow;
  spotted: {
    zone: string | null;
    u: number | null;
    v: number | null;
    matched_rounds: number;
    total_scoped_rounds: number;
    small_sample_warning: boolean;
  };
  predicted_teammates: FogPredictedZone[];
  lurk_alert: FogPredictedZone | null;
  available_hot_zones: FogHotZone[];
}

export function fetchFogOfWar(params: {
  team: string;
  mapName: string;
  side?: SideFilter;
  spottedU?: number | null;
  spottedV?: number | null;
  spottedZone?: string | null;
  clockWindow?: FogClockWindow;
  halfLifeDays?: number;
}): Promise<FogOfWarResponse> {
  const query = new URLSearchParams({
    team: params.team,
    map_name: params.mapName,
    side: params.side ?? "all",
    clock_window: params.clockWindow ?? "early",
    half_life_days: String(params.halfLifeDays ?? 45),
  });
  if (params.spottedU != null) query.set("spotted_u", String(params.spottedU));
  if (params.spottedV != null) query.set("spotted_v", String(params.spottedV));
  if (params.spottedZone) query.set("spotted_zone", params.spottedZone);
  return requestJson(`/api/analytics/fog-of-war?${query.toString()}`);
}

export function fetchBacktest(
  team: string,
  mapName: string,
  halfLifeDays: number,
): Promise<BacktestResponse> {
  const query = new URLSearchParams({
    team,
    map_name: mapName,
    half_life_days: String(halfLifeDays),
  });
  return requestJson(`/api/analytics/backtest?${query.toString()}`);
}

export function getPlayersProfile(params?: {
  team?: string;
  map_name?: string;
  limit?: number;
}): Promise<PlayersProfileResponse> {
  const query = new URLSearchParams();
  if (params?.team && params.team !== "all") query.set("team", params.team);
  if (params?.map_name && params.map_name !== "all") query.set("map_name", params.map_name);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return requestJson(`/api/analytics/players${suffix}`);
}

export interface VetoTeamMapStat {
  rounds: number;
  wins: number;
  matches: number;
  win_rate: number | null;
  atk_win_rate: number | null;
  def_win_rate: number | null;
  sniper_kills: number;
}

export interface VetoMapEntry {
  map_name: string;
  team_a: VetoTeamMapStat;
  team_b: VetoTeamMapStat;
  h2h: { rounds: number; a_wins: number; b_wins: number };
  edge_score: number;
  recommendation_tag: string;
  total_pool_rounds: number;
}

export interface VetoMatrixResponse {
  team_a: string;
  team_b: string;
  map_count: number;
  suggested_team_a_pick: string | null;
  suggested_team_a_ban: string | null;
  maps: VetoMapEntry[];
}

export type HighlightCategory = "all" | "ace_4k" | "op_lockdown" | "eco_upset" | "multi_3k";

export interface HighlightReelItem {
  id: string;
  category: Exclude<HighlightCategory, "all">;
  badge: string;
  title: string;
  subtitle: string;
  series_id: string;
  map_name: string;
  round_number: number;
  featured_player: string;
  featured_team: string;
  opponent_team: string;
  agent: string | null;
  weapon: string | null;
  kills_in_round: number;
  sniper_kills_in_round: number;
  total_round_kills: number;
  attack_economy: string;
  defense_economy: string;
  winner: string | null;
  score: number;
}

export interface HighlightsVaultResponse {
  category: string;
  counts: Record<HighlightCategory, number>;
  highlights: HighlightReelItem[];
}

export function getVetoMatrix(teamA: string, teamB: string): Promise<VetoMatrixResponse> {
  const query = new URLSearchParams({ team_a: teamA, team_b: teamB });
  return requestJson(`/api/analytics/veto?${query.toString()}`);
}

export function getHighlightsVault(params?: {
  category?: HighlightCategory;
  team?: string;
  map_name?: string;
  limit?: number;
}): Promise<HighlightsVaultResponse> {
  const query = new URLSearchParams();
  if (params?.category && params.category !== "all") query.set("category", params.category);
  if (params?.team && params.team !== "all") query.set("team", params.team);
  if (params?.map_name && params.map_name !== "all") query.set("map_name", params.map_name);
  if (params?.limit) query.set("limit", String(params.limit));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return requestJson(`/api/analytics/highlights${suffix}`);
}

export interface StratUtilityRecommendation {
  kind: "smoke" | "flash";
  u: number;
  v: number;
  label: string;
  reason: string;
}

export interface StratCritiqueResponse {
  engine: string;
  vision_used: boolean;
  grounded: boolean;
  score: number;
  grade: "S" | "A" | "B" | "C";
  headline: string;
  verdict: string;
  strengths: string[];
  vulnerabilities: string[];
  recommended_utility: StratUtilityRecommendation[];
  smoke_physics: {
    total_sniper_lanes: number;
    blocked_sniper_lanes: number;
    threat_reduction_pct: number;
  };
}

export function postCritiqueStrat(payload: {
  team: string;
  map_name: string;
  side?: SideFilter;
  opponent_team?: string | null;
  stamps: Array<{ kind: string; u: number; v: number; color: string }>;
  strokes: Array<{ tool: string; color: string; points: Array<{ u: number; v: number }> }>;
  image_base64?: string | null;
}): Promise<StratCritiqueResponse> {
  return requestJson("/api/ai/critique-strat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export interface PlaybookWaypoint {
  t: number;
  u: number;
  v: number;
}

export interface PlaybookToken {
  id: string;
  team: "attack" | "defense";
  agent: string;
  label: string;
  u: number;
  v: number;
  waypoints: PlaybookWaypoint[];
}

export interface PlaybookUtilityTrigger {
  id: string;
  kind: "smoke" | "flash" | "recon";
  u: number;
  v: number;
  time: number;
  label: string;
}

export interface PlaybookPayload {
  tokens: PlaybookToken[];
  triggers: PlaybookUtilityTrigger[];
}

export interface PlaybookRecord {
  id: string;
  name: string;
  map_name: string;
  team: string;
  side: string;
  notes: string;
  payload: PlaybookPayload;
  created_at: string;
  updated_at: string;
}

export interface PlaybooksListResponse {
  count: number;
  playbooks: PlaybookRecord[];
}

export function getPlaybooks(mapName?: string): Promise<PlaybooksListResponse> {
  const suffix = mapName && mapName !== "all" ? `?map_name=${encodeURIComponent(mapName)}` : "";
  return requestJson(`/api/playbooks${suffix}`);
}

export function savePlaybook(payload: {
  id?: string;
  name: string;
  map_name: string;
  team: string;
  side: string;
  notes: string;
  payload: PlaybookPayload;
}): Promise<PlaybookRecord> {
  return requestJson("/api/playbooks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deletePlaybook(playbookId: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/playbooks/${encodeURIComponent(playbookId)}`, {
    method: "DELETE",
  });
}

export interface AutoBuildPlaybookResponse {
  name: string;
  map_name: string;
  team: string;
  opponent_team: string | null;
  side: string;
  notes: string;
  payload: PlaybookPayload;
  telemetry_summary: {
    sample_rounds: number;
    smokes_plotted: number;
    sniper_lanes_indexed: number;
    target_label: string;
  };
}

export function postAutoBuildPlaybook(payload: {
  team: string;
  opponent_team?: string | null;
  map_name: string;
  side?: "attack" | "defense";
}): Promise<AutoBuildPlaybookResponse> {
  return requestJson("/api/playbooks/auto-build", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
