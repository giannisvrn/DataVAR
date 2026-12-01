'use client';

import { useQueryStates } from 'nuqs';
import { playerSearchParams } from '@/lib/searchparams';
import type { PlayerFilters } from '../api/types';
import { toFilters } from '../api/filters';

/** URL state for player search, and the filters object the query uses. */
export function usePlayerSearch() {
  const [params, setParams] = useQueryStates(playerSearchParams, { shallow: true });
  const filters: PlayerFilters = toFilters(params);
  return { params, setParams, filters };
}
