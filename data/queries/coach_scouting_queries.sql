-- Sniper Lethality by Economy Tier
-- Shows player/team sniper kill counts and the economy tier faced in each round.
SELECT
    k.killer_team AS team,
    k.killer AS player,
    k.weapon_name,
    k.economy_tier,
    COUNT(*) AS sniper_kills,
    COUNT(DISTINCT k.series_id || ':' || k.map_name || ':' || k.round_number) AS kill_rounds,
    COUNT(DISTINCT k.series_id) AS sample_matches
FROM kills AS k
WHERE k.is_sniper = 1
GROUP BY k.killer_team, k.killer, k.weapon_name, k.economy_tier
ORDER BY sniper_kills DESC;

-- Utility Timing Cadence
-- Compares early (0-30s), mid (30-70s), and late (70s+) ability use.
SELECT
    team,
    map_name,
    CASE
        WHEN clock_seconds < 30 THEN 'early'
        WHEN clock_seconds < 70 THEN 'mid'
        ELSE 'late'
    END AS cadence,
    ability_name,
    placement_confidence,
    COUNT(*) AS casts,
    COUNT(DISTINCT series_id || ':' || map_name || ':' || round_number) AS sample_rounds,
    COUNT(DISTINCT series_id) AS sample_matches
FROM ability_casts
WHERE clock_seconds IS NOT NULL
GROUP BY team, map_name, cadence, ability_name, placement_confidence
ORDER BY team, map_name, cadence, casts DESC;

-- First-Blood Map Control
-- Measures opening-kill share by team and map with exact round/match denominators.
SELECT
    killer_team AS team,
    map_name,
    COUNT(*) AS opening_kills,
    COUNT(DISTINCT series_id || ':' || map_name || ':' || round_number) AS opening_kill_rounds,
    COUNT(DISTINCT series_id) AS sample_matches
FROM kills
WHERE is_opening_duel = 1
GROUP BY killer_team, map_name
ORDER BY opening_kills DESC;

-- Single-Match Outlier Audit
-- Flags strong-looking map/weapon/player rows backed by only one series.
SELECT
    killer_team AS team,
    map_name,
    killer AS player,
    weapon_name,
    COUNT(*) AS kills,
    COUNT(DISTINCT series_id || ':' || map_name || ':' || round_number) AS kill_rounds,
    COUNT(DISTINCT series_id) AS sample_matches,
    CASE WHEN COUNT(DISTINCT series_id) = 1 THEN 1 ELSE 0 END AS single_match_spike
FROM kills
GROUP BY killer_team, map_name, killer, weapon_name
ORDER BY single_match_spike DESC, kills DESC;