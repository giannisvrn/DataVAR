'use client';

import { useSuspenseQuery } from '@tanstack/react-query';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useDebouncedCallback } from '@/hooks/use-debounced-callback';
import { playerQueries } from '../api/queries';
import { METRICS, POSITION_SHORT, SCOUTING_POSITIONS } from '../metrics';
import { usePlayerSearch } from './use-player-search';

const MINUTE_OPTIONS = [0, 450, 900, 1350, 1800, 2700];
const PERCENTILE_OPTIONS = [50, 70, 80, 90];

export function PlayerFilters() {
  const { params, setParams } = usePlayerSearch();
  const { data: seasons } = useSuspenseQuery(playerQueries.seasons());
  const [search, setSearch] = React.useState(params.q ?? '');
  const pushSearch = useDebouncedCallback((value: string) => {
    void setParams({ q: value || null, page: 1 });
  }, 300);

  const pooled = seasons.filter((s) => s.in_pool);
  const others = seasons.filter((s) => !s.in_pool);
  const filtered =
    params.q || params.pos.length > 0 || params.season !== 'pool' || params.minMinutes !== 900 || params.metric;

  return (
    <div className='grid gap-4 border-b pb-4 md:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_minmax(14rem,1fr)_auto_auto]'>
      <div className='grid gap-1.5'>
        <Label htmlFor='player-search'>Player</Label>
        <Input
          id='player-search'
          type='search'
          placeholder='Search by name'
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            pushSearch(e.target.value);
          }}
        />
      </div>

      <div className='grid gap-1.5'>
        <Label htmlFor='player-season'>Competition</Label>
        <Select
          value={params.season}
          onValueChange={(value) => void setParams({ season: value as string, page: 1 })}
        >
          <SelectTrigger id='player-season' className='w-full'>
            <SelectValue>
              {(value: string) =>
                value === 'pool'
                  ? 'Big four leagues 2015/16'
                  : value === 'all'
                    ? 'All competitions'
                    : (seasons.find((s) => s.key === value)?.label ?? value)
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value='pool'>Big four leagues 2015/16</SelectItem>
              <SelectItem value='all'>All competitions</SelectItem>
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>With percentiles</SelectLabel>
              {pooled.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Without percentiles</SelectLabel>
              {others.map((s) => (
                <SelectItem key={s.key} value={s.key}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      <div className='grid gap-1.5'>
        <Label htmlFor='player-minutes'>Minimum minutes</Label>
        <Select
          value={String(params.minMinutes)}
          onValueChange={(value) => void setParams({ minMinutes: Number(value), page: 1 })}
        >
          <SelectTrigger id='player-minutes' className='w-full md:w-32'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {MINUTE_OPTIONS.map((m) => (
              <SelectItem key={m} value={String(m)}>
                {m === 0 ? 'Any' : m.toLocaleString('en-GB')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className='grid gap-1.5'>
        <Label id='player-top-label'>Top players in</Label>
        <div className='flex gap-2' aria-labelledby='player-top-label'>
          <Select
            value={params.metric ?? 'none'}
            onValueChange={(value) =>
              void setParams({
                metric: value === 'none' ? null : (value as string),
                minPct: value === 'none' ? null : (params.minPct ?? 80),
                page: 1
              })
            }
          >
            <SelectTrigger aria-label='Metric' className='w-full md:w-52'>
              <SelectValue>
                {(value: string) =>
                  value === 'none'
                    ? 'Any metric'
                    : (METRICS.find((m) => m.key === value)?.label ?? value)
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='none'>Any metric</SelectItem>
              {METRICS.map((m) => (
                <SelectItem key={m.key} value={m.key}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={String(params.minPct ?? 80)}
            disabled={!params.metric}
            onValueChange={(value) => void setParams({ minPct: Number(value), page: 1 })}
          >
            <SelectTrigger aria-label='Percentile' className='w-28'>
              <SelectValue>{(value: string) => `Top ${100 - Number(value)}%`}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {PERCENTILE_OPTIONS.map((p) => (
                <SelectItem key={p} value={String(p)}>
                  Top {100 - p}%
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className='flex flex-wrap items-center gap-3 md:col-span-2 xl:col-span-4'>
        <ToggleGroup
          multiple
          variant='outline'
          size='sm'
          value={params.pos}
          onValueChange={(value: string[]) => void setParams({ pos: value, page: 1 })}
          aria-label='Positions'
        >
          {SCOUTING_POSITIONS.map((p) => (
            <ToggleGroupItem key={p} value={p} aria-label={p} title={p}>
              {POSITION_SHORT[p]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {filtered && (
          <Button
            variant='ghost'
            size='sm'
            onClick={() => {
              setSearch('');
              void setParams({
                q: null,
                pos: [],
                season: 'pool',
                minMinutes: 900,
                metric: null,
                minPct: null,
                page: 1
              });
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}
