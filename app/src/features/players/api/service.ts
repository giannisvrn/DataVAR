'use server';

import { query } from '@/lib/db';
import { METRIC_KEYS, SCOUTING_POSITIONS } from '../metrics';
import type { PlayerFilters, PlayerRow, PlayersResponse, SeasonOption } from './types';

// Sorting and metric filters come from the URL, so only whitelisted column
// names ever reach the SQL text; every value goes in as a parameter.
const SORTABLE: Record<string, string> = {
  display_name: 'p.display_name',
  team_name: 't.team_name',
  minutes: 's.minutes_played',
  ...Object.fromEntries(METRIC_KEYS.map((k) => [k, `s.${k}`]))
};

const METRIC_COLUMNS = METRIC_KEYS.map((k) => `s.${k}, s.${k}_pct`).join(',\n    ');

export async function getPlayers(filters: PlayerFilters): Promise<PlayersResponse> {
  const where = ['s.minutes_played >= $minMinutes', "s.scouting_position != 'Unknown'"];
  const params: Record<string, string | number> = {
    minMinutes: Math.max(0, filters.minMinutes),
    limit: Math.min(Math.max(filters.limit, 1), 100),
    offset: (Math.max(filters.page, 1) - 1) * Math.min(Math.max(filters.limit, 1), 100)
  };

  if (filters.season === 'pool') {
    where.push('s.percentile_pool is not null');
  } else if (filters.season !== 'all') {
    where.push('s.competition_season_key = $season');
    params.season = filters.season;
  }

  const positions = (filters.positions ?? []).filter((p) =>
    (SCOUTING_POSITIONS as readonly string[]).includes(p)
  );
  if (positions.length > 0) {
    where.push(`s.scouting_position in (${positions.map((_, i) => `$pos${i}`).join(', ')})`);
    positions.forEach((p, i) => (params[`pos${i}`] = p));
  }

  if (filters.search) {
    where.push('(p.display_name ilike $search or p.player_name ilike $search)');
    params.search = `%${filters.search}%`;
  }

  if (filters.metric && METRIC_KEYS.includes(filters.metric) && filters.minPercentile) {
    where.push(`s.${filters.metric}_pct >= $minPercentile`);
    params.minPercentile = filters.minPercentile;
  }

  // Default: the most valuable players per 90 by VAEP.
  let orderBy = 's.vaep_per90 desc nulls last, s.minutes_played desc';
  try {
    const sort = filters.sort ? (JSON.parse(filters.sort) as { id: string; desc: boolean }[]) : [];
    const parts = sort
      .filter((s) => s.id in SORTABLE)
      .map((s) => `${SORTABLE[s.id]} ${s.desc ? 'desc' : 'asc'} nulls last`);
    if (parts.length > 0) orderBy = `${parts.join(', ')}, s.minutes_played desc`;
  } catch {
    // Ignore a malformed sort parameter and use the default order.
  }

  const rows = await query<PlayerRow & { total: number }>(
    `
  select
    s.player_season_key,
    s.player_key,
    p.display_name,
    t.team_name,
    c.label as competition,
    s.competition_season_key,
    s.scouting_position,
    s.minutes_played::integer as minutes,
    s.matches_played::integer as matches,
    s.is_percentile_eligible,
    ${METRIC_COLUMNS},
    count(*) over ()::integer as total
  from marts.fct_player_season as s
  join marts.dim_player as p using (player_key)
  join marts.dim_team as t on t.team_key = s.team_key
  join marts.dim_competition as c using (competition_season_key)
  where ${where.join(' and ')}
  order by ${orderBy}
  limit $limit offset $offset`,
    params
  );

  return {
    rows: rows.map(({ total: _total, ...row }) => row as PlayerRow),
    total: rows[0]?.total ?? 0
  };
}

export async function getSeasonOptions(): Promise<SeasonOption[]> {
  return query<SeasonOption>(`
  select
    c.competition_season_key as key,
    c.label,
    c.provider,
    pp.percentile_pool is not null as in_pool
  from marts.dim_competition as c
  left join reference.percentile_pools as pp using (competition_season_key)
  where c.matches_with_events > 0
  order by in_pool desc, c.label`);
}
