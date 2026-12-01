import {
  createSearchParamsCache,
  createSerializer,
  parseAsArrayOf,
  parseAsInteger,
  parseAsString
} from 'nuqs/server';

import { getSortingStateParser } from '@/lib/data-table-parsers';

// Player search state, shared by the server prefetch and the client hooks.
export const playerSearchParams = {
  page: parseAsInteger.withDefault(1),
  perPage: parseAsInteger.withDefault(25),
  q: parseAsString,
  season: parseAsString.withDefault('pool'),
  pos: parseAsArrayOf(parseAsString).withDefault([]),
  minMinutes: parseAsInteger.withDefault(900),
  metric: parseAsString,
  minPct: parseAsInteger,
  sort: getSortingStateParser().withDefault([])
};

export const playerSearchCache = createSearchParamsCache(playerSearchParams);
export const serializePlayerSearch = createSerializer(playerSearchParams);
