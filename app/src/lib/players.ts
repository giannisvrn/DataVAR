import "server-only";

import { db, likeEscape, searchText } from "@/lib/db";
import { METRICS, type MetricKey } from "@/lib/metrics";
import { PAGE_SIZE, type SearchFilters, type SortKey } from "@/lib/search-params";

export type Competition = { key: string; label: string; players: number; hasPercentiles: boolean };

export type PlayerRow = {
  slug: string;
  name: string;
  team: string | null;
  competition: string;
  position: string;
  minutes: number;
  matches: number;
} & Record<MetricKey | `${MetricKey}_pct`, number | null>;

const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
const METRIC_COLUMNS = [...METRIC_KEYS, ...METRIC_KEYS.map((k) => `${k}_pct`)];

export async function listCompetitions(): Promise<Competition[]> {
  const rows = await db()<{ key: string; label: string; players: number; has_pct: boolean }[]>`
    select key, label, players, has_pct
    from app.competitions
    order by first_match_date desc nulls last, label
  `;
  return rows.map((r) => ({ key: r.key, label: r.label, players: r.players, hasPercentiles: r.has_pct }));
}

// Sortable columns. Only these names ever reach the SQL, and as quoted identifiers.
const SORT_COLUMN: Record<SortKey, string> = {
  name: "name",
  minutes: "minutes_played",
  ...(Object.fromEntries(METRIC_KEYS.map((k) => [k, k])) as Record<MetricKey, string>),
};

export async function searchPlayers(f: SearchFilters): Promise<{ rows: PlayerRow[]; total: number }> {
  const sql = db();
  const like = f.q ? `%${likeEscape(searchText(f.q))}%` : "";
  // Metric keys come from the METRICS whitelist (parseFilters drops anything else);
  // thresholds are bound as parameters.
  const metricWhere = f.metrics.reduce(
    (acc, m) => sql`${acc} and ${sql(m.mode === "pct" ? `${m.key}_pct` : m.key)} >= ${m.min}`,
    sql``,
  );
  const order = sql`${sql(SORT_COLUMN[f.sort])} ${f.dir === "asc" ? sql`asc` : sql`desc`} nulls last, name asc`;

  const rows = await sql<(PlayerRow & { total: number })[]>`
    select slug, name, team, competition, scouting_position as position,
           minutes_played as minutes, matches_played as matches,
           ${sql(METRIC_COLUMNS)},
           count(*) over ()::integer as total
    from app.player_seasons
    where minutes_played >= ${f.min}
      and (${f.comp} = '' or competition_season_key = ${f.comp})
      and (${f.pos} = '' or scouting_position = ${f.pos})
      and (${like} = '' or name_search like ${like} or team_search like ${like})
      ${metricWhere}
    order by ${order}
    limit ${PAGE_SIZE} offset ${(f.page - 1) * PAGE_SIZE}
  `;

  return { total: rows.length ? rows[0].total : 0, rows };
}

export type PlayerHit = {
  slug: string;
  name: string;
  team: string | null;
  competition: string;
  position: string;
  minutes: number;
};

/** Typeahead for the compare picker: best-known player-seasons first. */
export async function quickSearch(q: string, limit = 8): Promise<PlayerHit[]> {
  const term = searchText(q.trim().slice(0, 60));
  if (term.length < 2) return [];
  const contains = `%${likeEscape(term)}%`;
  const prefix = `${likeEscape(term)}%`;
  return db()<PlayerHit[]>`
    select slug, name, team, competition, scouting_position as position, minutes_played as minutes
    from app.player_seasons
    where name_search like ${contains} or full_name_search like ${contains}
    order by (name_search like ${prefix}) desc, minutes_played desc
    limit ${limit}
  `;
}
