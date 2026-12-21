CREATE TABLE IF NOT EXISTS series (
    series_id TEXT PRIMARY KEY,
    teams TEXT NOT NULL,
    event TEXT,
    stage TEXT,
    scheduled_start TEXT,
    is_cloud9 INTEGER NOT NULL DEFAULT 0,
    is_cloud9_gc INTEGER NOT NULL DEFAULT 0,
    ingested_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS maps (
    map_id TEXT PRIMARY KEY,
    series_id TEXT NOT NULL REFERENCES series(series_id) ON DELETE CASCADE,
    game_id TEXT,
    map_name TEXT NOT NULL,
    sequence_number INTEGER,
    team_scores_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS rounds (
    round_id TEXT PRIMARY KEY,
    series_id TEXT NOT NULL REFERENCES series(series_id) ON DELETE CASCADE,
    game_id TEXT,
    map_name TEXT NOT NULL,
    round_number INTEGER NOT NULL,
    attacking_team TEXT,
    defending_team TEXT,
    winner TEXT,
    attack_economy_tier TEXT NOT NULL DEFAULT 'unknown',
    defense_economy_tier TEXT NOT NULL DEFAULT 'unknown',
    attack_loadout_value REAL,
    defense_loadout_value REAL,
    clock_seconds REAL,
    started_at TEXT,
    UNIQUE (series_id, game_id, round_number)
);

CREATE TABLE IF NOT EXISTS kills (
    kill_id TEXT PRIMARY KEY,
    grid_event_id TEXT,
    series_id TEXT NOT NULL REFERENCES series(series_id) ON DELETE CASCADE,
    game_id TEXT,
    map_name TEXT NOT NULL,
    round_number INTEGER,
    killer TEXT NOT NULL,
    victim TEXT NOT NULL,
    killer_team TEXT,
    victim_team TEXT,
    side TEXT,
    weapon_name TEXT,
    is_sniper INTEGER NOT NULL DEFAULT 0,
    is_opening_duel INTEGER NOT NULL DEFAULT 0,
    economy_tier TEXT NOT NULL DEFAULT 'unknown',
    clock_seconds REAL,
    occurred_at TEXT,
    killer_u REAL,
    killer_v REAL,
    victim_u REAL,
    victim_v REAL,
    UNIQUE (series_id, grid_event_id)
);

CREATE TABLE IF NOT EXISTS ability_casts (
    cast_id TEXT PRIMARY KEY,
    grid_event_id TEXT NOT NULL,
    series_id TEXT NOT NULL REFERENCES series(series_id) ON DELETE CASCADE,
    game_id TEXT,
    map_name TEXT NOT NULL,
    round_number INTEGER,
    team TEXT,
    side TEXT,
    player TEXT NOT NULL,
    agent TEXT,
    ability_name TEXT NOT NULL,
    placement_confidence TEXT NOT NULL CHECK (
        placement_confidence IN ('confirmed_placement', 'cast_origin', 'aim_inferred')
    ),
    gap_exceeded INTEGER NOT NULL DEFAULT 0,
    occurred_at TEXT,
    clock_seconds REAL,
    world_x REAL,
    world_y REAL,
    world_z REAL,
    u REAL,
    v REAL,
    aim_x REAL,
    aim_y REAL,
    aim_z REAL,
    orientation_json TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (series_id, grid_event_id)
);

CREATE INDEX IF NOT EXISTS idx_series_teams ON series(teams);
CREATE INDEX IF NOT EXISTS idx_maps_series_name ON maps(series_id, map_name);
CREATE INDEX IF NOT EXISTS idx_rounds_team_map ON rounds(map_name, attacking_team, defending_team);
CREATE INDEX IF NOT EXISTS idx_rounds_economy ON rounds(attack_economy_tier, defense_economy_tier);
CREATE INDEX IF NOT EXISTS idx_kills_team_player_map ON kills(killer_team, killer, map_name);
CREATE INDEX IF NOT EXISTS idx_kills_weapon_economy ON kills(weapon_name, economy_tier);
CREATE INDEX IF NOT EXISTS idx_kills_round ON kills(series_id, map_name, round_number);
CREATE INDEX IF NOT EXISTS idx_casts_team_map_ability ON ability_casts(team, map_name, ability_name);
CREATE INDEX IF NOT EXISTS idx_casts_round_clock ON ability_casts(series_id, map_name, round_number, clock_seconds);