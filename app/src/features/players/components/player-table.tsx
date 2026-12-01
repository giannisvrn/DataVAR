'use client';

import { useSuspenseQuery } from '@tanstack/react-query';
import { Subscribe } from '@tanstack/react-table';
import Link from 'next/link';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableViewOptions } from '@/components/data-table/data-table-view-options';
import { buttonVariants } from '@/components/ui/button';
import { useDataTable } from '@/hooks/use-data-table';
import { playerQueries } from '../api/queries';
import { DEFAULT_SEARCH_METRICS, METRIC_KEYS } from '../metrics';
import { columns } from './columns';
import { usePlayerSearch } from './use-player-search';

const HIDDEN_METRICS = Object.fromEntries(
  METRIC_KEYS.filter((k) => !DEFAULT_SEARCH_METRICS.includes(k)).map((k) => [k, false])
);

export function PlayerTable() {
  const { params, filters } = usePlayerSearch();
  const { data } = useSuspenseQuery(playerQueries.list(filters));
  const singleSeason = params.season !== 'pool' && params.season !== 'all';

  const { table } = useDataTable({
    data: data.rows,
    columns,
    pageCount: Math.max(1, Math.ceil(data.total / params.perPage)),
    getRowId: (row) => row.player_season_key,
    enableRowSelection: true,
    shallow: true,
    initialState: {
      pagination: { pageIndex: 0, pageSize: 25 },
      columnVisibility: { ...HIDDEN_METRICS, competition: !singleSeason },
      columnPinning: { start: ['select', 'display_name'], end: [] }
    }
  });

  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-muted-foreground text-sm' aria-live='polite'>
          {data.total.toLocaleString('en-GB')} players
        </p>
        <div className='flex items-center gap-2'>
          <Subscribe source={table.atoms.rowSelection} selector={(s) => Object.keys(s)}>
            {(selected) =>
              selected.length < 2 ? (
                <span className='text-muted-foreground text-sm'>
                  Tick 2 or 3 players to compare them
                </span>
              ) : (
                <Link
                  href={`/compare?p=${selected.map(encodeURIComponent).join(',')}`}
                  className={buttonVariants({ size: 'sm' })}
                >
                  Compare {selected.length} players
                </Link>
              )
            }
          </Subscribe>
          <DataTableViewOptions table={table} align='end' />
        </div>
      </div>
      <DataTable table={table} aria-label='Players' />
    </div>
  );
}
