import "server-only";

import { db } from "@/lib/db";
import type { MetricKey } from "@/lib/metrics";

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
  const rows = await db()<PlayerSeason[]>`
    select *, scouting_position as position
    from app.player_seasons
    where slug = ${slug}
  `;
  return rows[0] ?? null;
}

export type OtherSeason = { slug: string; competition: string; team: string | null; minutes: number };

export async function getSeasons(playerKey: string): Promise<OtherSeason[]> {
  return db()<OtherSeason[]>`
    select slug, competition, team, minutes_played as minutes
    from app.player_seasons
    where player_key = ${playerKey}
    order by competition_start desc nulls last
  `;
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
  return db()<Shot[]>`
    select x, y, xg, is_goal, result, body_part, minute, match
    from app.shots
    where player_key = ${playerKey} and competition_season_key = ${competitionSeasonKey}
    order by is_goal, xg
  `;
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
  return db()<MatchRow[]>`
    select to_char(match_date, 'YYYY-MM-DD') as match_date, opponent, is_home, minutes,
           vaep, npxg, xa, goals
    from app.player_matches
    where player_key = ${playerKey} and competition_season_key = ${competitionSeasonKey}
    order by match_date
  `;
}

export type SimilarPlayer = {
  slug: string;
  name: string;
  team: string | null;
  competition: string;
  similarity: number;
  drivers: { key: string; share: number }[];
};

export async function getSimilar(slug: string, limit = 8): Promise<SimilarPlayer[]> {
  const rows = await db()<
    {
      slug: string;
      name: string;
      team: string | null;
      competition: string;
      similarity: number;
      driver_1: string | null;
      driver_2: string | null;
      driver_3: string | null;
      driver_1_share: number | null;
      driver_2_share: number | null;
      driver_3_share: number | null;
    }[]
  >`
    select similar_slug as slug, name, team, competition, similarity,
           driver_1, driver_2, driver_3, driver_1_share, driver_2_share, driver_3_share
    from app.similar_players
    where slug = ${slug}
    order by rank
    limit ${limit}
  `;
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
  return db()<Zone[]>`
    select action_type, zone_x, zone_y, actions, completed, progressive,
           prog_dx, prog_dy, share_of_actions
    from app.zones
    where player_season_key = ${playerSeasonKey}
  `;
}
