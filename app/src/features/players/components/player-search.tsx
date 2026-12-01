import { dehydrate, HydrationBoundary, noop } from '@tanstack/react-query';
import { getQueryClient } from '@/lib/query-client';
import { playerSearchCache } from '@/lib/searchparams';
import { playerQueries } from '../api/queries';
import { PlayerFilters } from './player-filters';
import { PlayerTable } from './player-table';
import { toFilters } from '../api/filters';

export default function PlayerSearch() {
  const queryClient = getQueryClient();
  void queryClient.query(playerQueries.seasons()).catch(noop);
  void queryClient.query(playerQueries.list(toFilters(playerSearchCache.all()))).catch(noop);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <div className='flex min-h-0 flex-1 flex-col gap-4'>
        <PlayerFilters />
        <PlayerTable />
      </div>
    </HydrationBoundary>
  );
}
