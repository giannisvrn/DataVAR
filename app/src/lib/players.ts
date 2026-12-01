import "server-only";

import { query } from "@/lib/db";
import { SLUG_SQL } from "@/lib/profile";
import { METRICS, type MetricKey } from "@/lib/metrics";
import { PAGE_SIZE, type SearchFilters, type SortKey } from "@/lib/search-params";

export type Competition = { key: string; label: string; players: number; hasPercentiles: boolean };

export type PlayerRow = {
  player_season_key: string;
  slug: string;
  name: string;
  team: string | null;
  competition: string;
  position: string;
  minutes: number;
  matches: number;
} & Record<MetricKey | `${MetricKey}_pct`, number | null>;

const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

export async function listCompetitions(): Promise<Competition[]> {
  const rows = await query<{ key: string; label: string; players: number | string; has_pct: boolean }>(`
    select c.competition_season_key as key, c.label, count(*) as players,
           bool_or(f.is_percentile_eligible) as has_pct
    from marts.fct_player_season f
    join marts.dim_competition c using (competition_season_key)
    group by c.competition_season_key, c.label, c.first_match_date
    order by c.first_match_date desc nulls last, c.label
  `);
  return rows.map((r) => ({ key: r.key, label: r.label, players: Number(r.players), hasPercentiles: r.has_pct }));
}

// Column expressions for each sort key. Only these strings ever reach the SQL.
const SORT_SQL: Record<SortKey, string> = {
  name: "name",
  minutes: "minutes",
  ...(Object.fromEntries(METRIC_KEYS.map((k) => [k, k])) as Record<MetricKey, string>),
};

export async function searchPlayers(f: SearchFilters): Promise<{ rows: PlayerRow[]; total: number }> {
  const metricCols = METRIC_KEYS.map((k) => `f.${k}, f.${k}_pct`).join(",\n        ");
  // Metric keys come from the METRICS whitelist (parseFilters drops anything else);
  // thresholds are bound as parameters.
  const metricWhere = f.metrics
    .map((m, i) => `and f.${m.mode === "pct" ? `${m.key}_pct` : m.key} >= $mf${i}`)
    .join("\n        ");
  const order = `${SORT_SQL[f.sort]} ${f.dir === "asc" ? "asc" : "desc"} nulls last, name asc`;
  const params = {
    q: f.q ? `%${f.q}%` : "",
    comp: f.comp,
    pos: f.pos,
    min: f.min,
    limit: PAGE_SIZE,
    offset: (f.page - 1) * PAGE_SIZE,
    ...Object.fromEntries(f.metrics.map((m, i) => [`mf${i}`, m.min])),
  };

  const rows = await query<PlayerRow & { total: number | string }>(
    `
    with filtered as (
      select
        f.player_season_key,
        ${SLUG_SQL("f.player_season_key")} as slug,
        p.display_name as name,
        t.team_name as team,
        c.label as competition,
        f.scouting_position as position,
        f.minutes_played as minutes,
        f.matches_played as matches,
        ${metricCols}
      from marts.fct_player_season f
      join marts.dim_player p using (player_key)
      join marts.dim_competition c using (competition_season_key)
      left join marts.dim_team t on t.team_key = f.team_key
      where f.minutes_played >= $min
        and ($comp = '' or f.competition_season_key = $comp)
        and ($pos = '' or f.scouting_position = $pos)
        and ($q = '' or strip_accents(p.display_name) ilike strip_accents($q)
                      or strip_accents(coalesce(t.team_name, '')) ilike strip_accents($q))
        ${metricWhere}
    )
    select *, count(*) over () as total
    from filtered
    order by ${order}
    limit $limit offset $offset
    `,
    params,
  );

  const total = rows.length ? Number(rows[0].total) : 0;
  return {
    total,
    rows: rows.map((r) => ({
      ...r,
      minutes: Number(r.minutes),
      matches: Number(r.matches),
    })),
  };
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
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const rows = await query<PlayerHit>(
    `
    select ${SLUG_SQL("f.player_season_key")} as slug, p.display_name as name, t.team_name as team,
           c.label as competition, f.scouting_position as position, f.minutes_played as minutes
    from marts.fct_player_season f
    join marts.dim_player p using (player_key)
    join marts.dim_competition c using (competition_season_key)
    left join marts.dim_team t on t.team_key = f.team_key
    where strip_accents(p.display_name) ilike strip_accents($q)
       or strip_accents(p.player_name) ilike strip_accents($q)
    order by (strip_accents(p.display_name) ilike strip_accents($prefix)) desc,
             f.minutes_played desc
    limit $limit
    `,
    { q: `%${term}%`, prefix: `${term}%`, limit },
  );
  return rows.map((r) => ({ ...r, minutes: Number(r.minutes) }));
}
