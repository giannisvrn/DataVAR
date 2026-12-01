import "server-only";

import { db, likeEscape, searchText } from "@/lib/db";

export type MatchSummary = {
  slug: string;
  match_key: string;
  provider: string;
  competition_season_key: string;
  competition: string;
  match_date: string | null;
  kick_off: string | null;
  label: string;
  home_team: string | null;
  away_team: string | null;
  home_score: number | null;
  away_score: number | null;
  stage: string | null;
  stadium: string | null;
  referee: string | null;
  went_to_extra_time: boolean | null;
  had_penalty_shootout: boolean | null;
  has_event_data: boolean;
  has_360: boolean;
  has_tracking: boolean;
  pitch_length_m: number;
  pitch_width_m: number;
  home_xg: number | null;
  away_xg: number | null;
  replay_clips: number;
};

export type MatchFilters = { q: string; comp: string; tracking: boolean; page: number };

export const MATCH_PAGE_SIZE = 40;

export function parseMatchFilters(raw: Record<string, string | string[] | undefined>): MatchFilters {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const page = Number(first(raw.page));
  return {
    q: first(raw.q).trim().slice(0, 80),
    comp: first(raw.comp).slice(0, 80),
    tracking: first(raw.tracking) === "1",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function matchQueryString(f: MatchFilters): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.comp) p.set("comp", f.comp);
  if (f.tracking) p.set("tracking", "1");
  if (f.page > 1) p.set("page", String(f.page));
  const s = p.toString();
  return s ? `?${s}` : "";
}

const SUMMARY_COLUMNS = [
  "slug",
  "match_key",
  "provider",
  "competition_season_key",
  "competition",
  "kick_off",
  "label",
  "home_team",
  "away_team",
  "home_score",
  "away_score",
  "stage",
  "stadium",
  "referee",
  "went_to_extra_time",
  "had_penalty_shootout",
  "has_event_data",
  "has_360",
  "has_tracking",
  "pitch_length_m",
  "pitch_width_m",
  "home_xg",
  "away_xg",
  "replay_clips",
];

export async function listMatches(f: MatchFilters): Promise<{ rows: MatchSummary[]; total: number }> {
  const sql = db();
  const like = f.q ? `%${likeEscape(searchText(f.q))}%` : "";
  const rows = await sql<(MatchSummary & { total: number })[]>`
    select ${sql(SUMMARY_COLUMNS)}, to_char(match_date, 'YYYY-MM-DD') as match_date,
           count(*) over ()::integer as total
    from app.matches
    where (${f.comp} = '' or competition_season_key = ${f.comp})
      and (${f.tracking} = false or has_tracking)
      and (${like} = '' or teams_search like ${like})
    order by has_tracking desc, match_date desc nulls last, label
    limit ${MATCH_PAGE_SIZE} offset ${(f.page - 1) * MATCH_PAGE_SIZE}
  `;
  return { rows, total: rows.length ? rows[0].total : 0 };
}

export async function listMatchCompetitions(): Promise<{ key: string; label: string; matches: number; tracking: boolean }[]> {
  return db()<{ key: string; label: string; matches: number; tracking: boolean }[]>`
    select competition_season_key as key, competition as label,
           count(*)::integer as matches, bool_or(has_tracking) as tracking
    from app.matches
    group by competition_season_key, competition
    order by bool_or(has_tracking) desc, max(match_date) desc nulls last, competition
  `;
}

export async function getMatch(slug: string): Promise<MatchSummary | null> {
  const sql = db();
  const rows = await sql<MatchSummary[]>`
    select ${sql(SUMMARY_COLUMNS)}, to_char(match_date, 'YYYY-MM-DD') as match_date
    from app.matches where slug = ${slug}
  `;
  return rows[0] ?? null;
}

export type MatchShot = {
  side: "home" | "away";
  player: string | null;
  player_slug: string | null;
  period: number;
  minute: number;
  x: number;
  y: number;
  xg: number;
  is_goal: boolean;
  is_penalty: boolean;
  result: string;
  body_part: string | null;
};

export async function getMatchShots(matchKey: string): Promise<MatchShot[]> {
  return db()<MatchShot[]>`
    select side, player, player_slug, period, minute, x, y, xg, is_goal, is_penalty, result, body_part
    from app.match_shots where match_key = ${matchKey}
    order by minute
  `;
}

export type MatchPlayer = {
  side: "home" | "away";
  player: string | null;
  player_slug: string | null;
  position: string | null;
  is_starter: boolean;
  minutes: number;
  vaep: number | null;
  goals: number;
  xg: number | null;
  xa: number | null;
};

export async function getMatchPlayers(matchKey: string): Promise<MatchPlayer[]> {
  return db()<MatchPlayer[]>`
    select side, player, player_slug, position, is_starter, minutes, vaep, goals, xg, xa
    from app.match_players where match_key = ${matchKey}
    order by vaep desc nulls last
  `;
}

export type PhysicalRow = {
  side: "home" | "away";
  player: string | null;
  jersey_no: number | null;
  minutes_tracked: number;
  distance_m: number;
  hsr_distance_m: number;
  sprint_distance_m: number;
  sprints: number;
  top_speed_kmh: number | null;
  distance_per90_m: number | null;
};

export async function getPhysical(matchKey: string): Promise<PhysicalRow[]> {
  return db()<PhysicalRow[]>`
    select side, player, jersey_no, minutes_tracked, distance_m, hsr_distance_m,
           sprint_distance_m, sprints, top_speed_kmh, distance_per90_m
    from app.physical where match_key = ${matchKey}
    order by side, distance_m desc
  `;
}

export type ClipPlayer = {
  key: string;
  side: "home" | "away";
  no: number | null;
  name: string | null;
  xy: ([number, number] | null)[];
};

export type ReplayClip = {
  clip_no: number;
  period: number;
  entry_s: number;
  start_s: number;
  attacking: "home" | "away";
  hz: number;
  samples: number;
  ball: ([number, number] | null)[];
  players: ClipPlayer[];
};

export async function getReplayClips(matchKey: string): Promise<ReplayClip[]> {
  const rows = await db()<(Omit<ReplayClip, "ball" | "players"> & { payload: string })[]>`
    select clip_no, period, entry_s, start_s, attacking, hz, samples, payload
    from app.replay_clips where match_key = ${matchKey}
    order by clip_no
  `;
  return rows.map(({ payload, ...r }) => {
    const p = JSON.parse(payload) as { ball: ReplayClip["ball"]; players: ClipPlayer[] };
    return { ...r, ball: p.ball, players: p.players };
  });
}
