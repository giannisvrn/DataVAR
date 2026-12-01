import type { PlayerFilters } from './types';

/** URL search state to the filters object the player query takes. Used on server and client. */
export function toFilters(params: {
  page: number;
  perPage: number;
  q: string | null;
  season: string;
  pos: string[];
  minMinutes: number;
  metric: string | null;
  minPct: number | null;
  sort: { id: string; desc: boolean }[];
}): PlayerFilters {
  return {
    page: params.page,
    limit: params.perPage,
    season: params.season,
    minMinutes: params.minMinutes,
    ...(params.q && { search: params.q }),
    ...(params.pos.length > 0 && { positions: params.pos }),
    ...(params.metric && params.minPct && { metric: params.metric, minPercentile: params.minPct }),
    ...(params.sort.length > 0 && { sort: JSON.stringify(params.sort) })
  };
}
