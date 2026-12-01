import "server-only";

import { query } from "@/lib/db";
import { METRICS, type MetricKey } from "@/lib/metrics";

/** URL slug for a player-season: every run of non-alphanumerics becomes "-". Unique in the marts. */
export const SLUG_SQL = (col: string) => `regexp_replace(${col}, '[^a-zA-Z0-9]+', '-', 'g')`;

const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

export type PlayerSeason = {
  player_season_key: string;
  player_key: string;
  competition_season_key: string;
  slug: string;
  name: string;
  full_name: string;
  country: string | null;
  team: string | null;
  competition: string;
  position: string;
  percentile_peers: number | null;
  percentile_pool: string | null;
  matches_played: number;
  matches_started: number;
  minutes_played: number;
  non_penalty_goals: number;
  assists: number;
  npxg: number | null;
  xa: number | null;
  passes: number;
  passes_completed: number;
  progressive_passes: number;
  carries: number;
  progressive_carries: number;
} & Record<MetricKey | `${MetricKey}_pct`, number | null>;

export async function getPlayerSeason(slug: string): Promise<PlayerSeason | null> {
  const metricCols = METRIC_KEYS.map((k) => `f.${k}, f.${k}_pct`).join(", ");
  const rows = await query<PlayerSeason>(
    `
    select
      f.player_season_key, f.player_key, f.competition_season_key,
      ${SLUG_SQL("f.player_season_key")} as slug,
      p.display_name as name, p.player_name as full_name, p.country_name as country,
      t.team_name as team, c.label as competition,
      f.scouting_position as position, f.percentile_peers, f.percentile_pool,
      f.matches_played, f.matches_started, f.minutes_played,
      f.non_penalty_goals::integer as non_penalty_goals, f.assists::integer as assists,
      f.npxg, f.xa,
      f.passes::integer as passes, f.passes_completed::integer as passes_completed,
      f.progressive_passes::integer as progressive_passes,
      f.carries::integer as carries, f.progressive_carries::integer as progressive_carries,
      ${metricCols}
    from marts.fct_player_season f
    join marts.dim_player p using (player_key)
    join marts.dim_competition c using (competition_season_key)
    left join marts.dim_team t on t.team_key = f.team_key
    where ${SLUG_SQL("f.player_season_key")} = $slug
    `,
    { slug },
  );
  const r = rows[0];
  if (!r) return null;
  return {
    ...r,
    matches_played: Number(r.matches_played),
    matches_started: Number(r.matches_started),
    percentile_peers: r.percentile_peers == null ? null : Number(r.percentile_peers),
  };
}

export type OtherSeason = { slug: string; competition: string; team: string | null; minutes: number };

export async function getSeasons(playerKey: string): Promise<OtherSeason[]> {
  const rows = await query<OtherSeason>(
    `
    select ${SLUG_SQL("f.player_season_key")} as slug, c.label as competition,
           t.team_name as team, f.minutes_played as minutes
    from marts.fct_player_season f
    join marts.dim_competition c using (competition_season_key)
    left join marts.dim_team t on t.team_key = f.team_key
    where f.player_key = $player
    order by c.first_match_date desc nulls last
    `,
    { player: playerKey },
  );
  return rows.map((r) => ({ ...r, minutes: Number(r.minutes) }));
}

export type Shot = {
  x: number;
  y: number;
  xg: number;
  is_goal: boolean;
  result: string;
  body_part: string | null;
  minute: number;
  match: string;
};

/** Non-penalty shots, with our own out-of-fold xG. Coordinates are metres on a 105 x 68 pitch. */
export async function getShots(playerKey: string, competitionSeasonKey: string): Promise<Shot[]> {
  return query<Shot>(
    `
    select s.x, s.y, s.xg, s.is_goal, s.result, s.body_part_type as body_part,
           s.match_minute as minute, m.label as match
    from marts.fct_shots s
    join marts.dim_match m using (match_key)
    where s.player_key = $player and m.competition_season_key = $comp and not s.is_penalty
    order by s.is_goal, s.xg
    `,
    { player: playerKey, comp: competitionSeasonKey },
  );
}

export type MatchRow = {
  match_date: string;
  opponent: string | null;
  is_home: boolean;
  minutes: number;
  vaep: number | null;
  npxg: number | null;
  xa: number | null;
  goals: number;
};

export async function getMatches(playerKey: string, competitionSeasonKey: string): Promise<MatchRow[]> {
  const rows = await query<MatchRow>(
    `
    select pm.match_date::varchar as match_date, o.team_name as opponent, pm.is_home,
           pm.minutes_played as minutes, pm.vaep, pm.npxg, pm.xa,
           pm.non_penalty_goals::integer as goals
    from marts.fct_player_match pm
    left join marts.dim_team o on o.team_key = pm.opponent_team_key
    where pm.player_key = $player and pm.competition_season_key = $comp and pm.has_event_data
    order by pm.match_date
    `,
    { player: playerKey, comp: competitionSeasonKey },
  );
  return rows.map((r) => ({ ...r, minutes: Number(r.minutes), goals: Number(r.goals) }));
}

export type SimilarPlayer = {
  slug: string;
  name: string;
  team: string | null;
  competition: string;
  similarity: number;
  drivers: { key: string; share: number }[];
};

export async function getSimilar(playerSeasonKey: string, limit = 8): Promise<SimilarPlayer[]> {
  const rows = await query<{
    slug: string; name: string; team: string | null; competition: string; similarity: number;
    driver_1: string | null; driver_2: string | null; driver_3: string | null;
    driver_1_share: number | null; driver_2_share: number | null; driver_3_share: number | null;
  }>(
    `
    select ${SLUG_SQL("s.similar_player_season_key")} as slug, p.display_name as name,
           t.team_name as team, c.label as competition, s.similarity,
           s.driver_1, s.driver_2, s.driver_3, s.driver_1_share, s.driver_2_share, s.driver_3_share
    from marts.player_similarity s
    join marts.fct_player_season f on f.player_season_key = s.similar_player_season_key
    join marts.dim_player p on p.player_key = f.player_key
    join marts.dim_competition c on c.competition_season_key = f.competition_season_key
    left join marts.dim_team t on t.team_key = f.team_key
    where s.player_season_key = $key
    order by s.rank
    limit $limit
    `,
    { key: playerSeasonKey, limit },
  );
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    team: r.team,
    competition: r.competition,
    similarity: r.similarity,
    drivers: ([1, 2, 3] as const)
      .map((i) => ({ key: r[`driver_${i}`], share: r[`driver_${i}_share`] }))
      .filter((d): d is { key: string; share: number } => d.key != null && d.share != null),
  }));
}

export type Zone = {
  action_type: "pass" | "carry";
  zone_x: number;
  zone_y: number;
  actions: number;
  completed: number;
  progressive: number;
  prog_dx: number | null;
  prog_dy: number | null;
  share_of_actions: number;
};

/** Where passes and carries start, aggregated by the pipeline (fct_player_season_zones). */
export async function getZones(playerSeasonKey: string): Promise<Zone[]> {
  const rows = await query<Zone>(
    `
    select action_type, zone_x, zone_y, actions, completed, progressive,
           prog_dx, prog_dy, share_of_actions
    from marts.fct_player_season_zones
    where player_season_key = $key
    `,
    { key: playerSeasonKey },
  );
  return rows.map((r) => ({
    ...r,
    actions: Number(r.actions),
    completed: Number(r.completed),
    progressive: Number(r.progressive),
  }));
}
