import { queryOptions } from '@tanstack/react-query';
import { getPlayers, getSeasonOptions } from './service';
import type { PlayerFilters } from './types';

export const playerQueries = {
  all: () => ['players'] as const,
  list: (filters: PlayerFilters) =>
    queryOptions({
      queryKey: [...playerQueries.all(), 'list', filters] as const,
      queryFn: () => getPlayers(filters)
    }),
  seasons: () =>
    queryOptions({
      queryKey: [...playerQueries.all(), 'seasons'] as const,
      queryFn: () => getSeasonOptions(),
      staleTime: Infinity
    })
};
