'use client';

import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { Checkbox } from '@/components/ui/checkbox';
import type { DataTableFeatures } from '@/lib/data-table-features';
import type { PlayerRow } from '../api/types';
import { METRICS, POSITION_SHORT, shortSeason } from '../metrics';
import { MetricCell } from './metric-cell';

export const MAX_COMPARE = 3;

export const columns: ColumnDef<DataTableFeatures, PlayerRow>[] = [
  {
    id: 'select',
    header: () => <span className='sr-only'>Select to compare</span>,
    cell: ({ row, table }) => {
      const selected = row.getIsSelected();
      const full = Object.keys(table.atoms.rowSelection.get()).length >= MAX_COMPARE;
      return (
        <Checkbox
          checked={selected}
          disabled={!selected && full}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={`Compare ${row.original.display_name}`}
        />
      );
    },
    enableSorting: false,
    enableHiding: false,
    size: 32
  },
  {
    id: 'display_name',
    accessorKey: 'display_name',
    header: ({ column }) => <DataTableColumnHeader column={column} label='Player' />,
    cell: ({ row }) => (
      <div className='flex min-w-44 flex-col'>
        <Link
          href={`/players/${encodeURIComponent(row.original.player_season_key)}`}
          className='font-medium underline-offset-4 hover:underline'
        >
          {row.original.display_name}
        </Link>
        <span className='text-muted-foreground text-xs'>{row.original.team_name}</span>
      </div>
    ),
    meta: { label: 'Player' },
    enableHiding: false
  },
  {
    id: 'scouting_position',
    accessorKey: 'scouting_position',
    header: 'Pos.',
    cell: ({ row }) => (
      <abbr title={row.original.scouting_position} className='text-sm no-underline'>
        {POSITION_SHORT[row.original.scouting_position] ?? row.original.scouting_position}
      </abbr>
    ),
    enableSorting: false,
    meta: { label: 'Position' }
  },
  {
    id: 'competition',
    accessorKey: 'competition',
    header: 'Competition',
    cell: ({ row }) => (
      <span className='text-muted-foreground text-sm whitespace-nowrap'>
        {shortSeason(row.original.competition)}
      </span>
    ),
    enableSorting: false,
    meta: { label: 'Competition' }
  },
  {
    id: 'minutes',
    accessorKey: 'minutes',
    header: ({ column }) => (
      <DataTableColumnHeader column={column} label='Mins' className='justify-end' />
    ),
    cell: ({ row }) => (
      <div className='text-right text-sm tabular-nums'>
        {row.original.minutes.toLocaleString('en-GB')}
      </div>
    ),
    meta: { label: 'Minutes' }
  },
  ...METRICS.map<ColumnDef<DataTableFeatures, PlayerRow>>((metric) => ({
    id: metric.key,
    accessorKey: metric.key,
    header: ({ column }) => (
      <DataTableColumnHeader
        column={column}
        label={metric.short}
        className='justify-end'
        title={metric.description}
      />
    ),
    cell: ({ row }) => (
      <MetricCell
        metric={metric}
        value={row.original[metric.key] as number | null}
        percentile={row.original[`${metric.key}_pct`] as number | null}
      />
    ),
    meta: { label: metric.label }
  }))
];
