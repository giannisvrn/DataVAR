import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { GROUP_COLOR, SEARCH_METRICS, positionShort } from "@/lib/metrics";
import { listCompetitions, searchPlayers, type PlayerRow } from "@/lib/players";
import { PAGE_SIZE, parseFilters, toQueryString, type SearchFilters } from "@/lib/search-params";
import { cn } from "@/lib/cn";
import { ClearFilters, CompareBar, CompareCheckbox, PendingRegion, ResultCount, SearchControls, SearchFrame, SortHeader } from "./search-controls";

const nf = new Intl.NumberFormat("en-GB");

export async function PlayerSearch({ searchParams }: { searchParams: PageProps<"/players">["searchParams"] }) {
  const filters = parseFilters(await searchParams);
  const [competitions, { rows, total }] = await Promise.all([listCompetitions(), searchPlayers(filters)]);
  // A page past the end (an old link, or filters that shrank the list) goes back to page 1.
  if (!rows.length && filters.page > 1) redirect(`/players${toQueryString({ ...filters, page: 1 })}`);
  const from = total ? (filters.page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(filters.page * PAGE_SIZE, total);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <SearchFrame filters={filters}>
      <SearchControls competitions={competitions} />
      <section aria-labelledby="results-h" className="mt-4 rounded border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id="results-h" className="caps text-[15px] font-bold">
            Results
          </h2>
          <ResultCount text={total ? `${nf.format(from)}–${nf.format(to)} of ${nf.format(total)} players` : "No players"} />
        </div>

        <PendingRegion>
          {rows.length ? (
            <ResultsTable rows={rows} offset={from - 1} />
          ) : (
            <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
              <p className="caps text-xl font-semibold">No players match these filters</p>
              <p className="max-w-[48ch] text-sm text-ink-2">
                Try a lower minutes threshold, another position, or a shorter name. Tournaments like the
                Euros have fewer minutes per player than a league season.
              </p>
              <ClearFilters />
            </div>
          )}
        </PendingRegion>

        {pages > 1 && <Pagination filters={filters} pages={pages} />}
      </section>
      <CompareBar />
    </SearchFrame>
  );
}

function ResultsTable({ rows, offset }: { rows: PlayerRow[]; offset: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1020px] border-collapse text-sm">
        <caption className="sr-only">
          Players with per-90 values and percentiles within their position. Use the column buttons to sort.
        </caption>
        <thead>
          <tr className="border-b border-line text-left">
            <th scope="col" className="w-10 pl-2">
              <span className="sr-only">Select to compare</span>
            </th>
            <th scope="col" className="w-8 py-2.5 pr-3 text-right text-xs font-medium text-ink-3">
              #
            </th>
            <SortHeader sortKey="name" label="Player" align="left" sticky />
            <th scope="col" className="caps px-3 py-2.5 text-[12px] font-semibold text-ink-3">
              Pos
            </th>
            <SortHeader sortKey="minutes" label="Min" />
            {SEARCH_METRICS.map((m) => (
              <SortHeader key={m.key} sortKey={m.key} label={m.label} title={m.title} color={GROUP_COLOR[m.group]} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.player_season_key} className="group border-b border-line last:border-0 hover:bg-surface-2">
              <td className="pl-2">
                <CompareCheckbox slug={r.slug} name={r.name} />
              </td>
              <td className="tnum py-2.5 pr-3 text-right text-xs text-ink-3">{offset + i + 1}</td>
              <td className="sticky left-0 z-10 max-w-[260px] bg-surface px-3 py-2 group-hover:bg-surface-2">
                <Link
                  href={`/players/${r.slug}`}
                  className="block truncate font-medium text-ink underline-offset-2 hover:text-accent-text hover:underline"
                  title={r.name}
                >
                  {r.name}
                </Link>
                <div className="truncate text-xs text-ink-3" title={`${r.team ?? "Unknown team"} · ${r.competition}`}>
                  {r.team ?? "Unknown team"} · {r.competition}
                </div>
              </td>
              <td className="px-3 py-2.5 whitespace-nowrap text-ink-2" title={r.position}>
                {positionShort(r.position)}
              </td>
              <td className="tnum px-3 py-2.5 text-right text-ink-2">{nf.format(Math.round(r.minutes))}</td>
              {SEARCH_METRICS.map((m) => (
                <td key={m.key} className="px-2 py-2.5">
                  <MetricCell value={r[m.key]} pct={r[`${m.key}_pct`]} color={GROUP_COLOR[m.group]} label={m.title} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MetricCell({ value, pct, color, label }: { value: number | null; pct: number | null; color: string; label: string }) {
  const p = pct == null ? null : Math.round(pct);
  return (
    <div className="flex items-center justify-end gap-2 whitespace-nowrap">
      <span className="tnum text-ink">{value == null ? "–" : value.toFixed(2)}</span>
      {p == null ? (
        <span className="w-[48px]" title="No percentile: under 900 minutes, or a competition outside the percentile pool" />
      ) : (
        <span className="flex w-[48px] items-center gap-1.5" role="img" aria-label={`${label}: ${p}th percentile`}>
          <span className="relative h-1.5 w-6 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset">
            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(p, 3)}%`, background: color }} />
          </span>
          <span className={cn("tnum w-6 text-right text-xs", p >= 90 ? "font-semibold text-ink" : "text-ink-3")}>{p}</span>
        </span>
      )}
    </div>
  );
}

function Pagination({ filters, pages }: { filters: SearchFilters; pages: number }) {
  const link = (page: number) => `/players${toQueryString({ ...filters, page })}`;
  const btn =
    "caps inline-flex h-9 items-center gap-1.5 rounded border border-line px-3 text-[13px] font-semibold transition-colors duration-150 hover:bg-surface-2";
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
      {filters.page > 1 ? (
        <Link href={link(filters.page - 1)} className={btn}>
          <ChevronLeft aria-hidden className="size-4" strokeWidth={1.8} />
          Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="tnum text-xs text-ink-3">
        Page {filters.page} of {pages}
      </span>
      {filters.page < pages ? (
        <Link href={link(filters.page + 1)} className={btn}>
          Next
          <ChevronRight aria-hidden className="size-4" strokeWidth={1.8} />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function SearchSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading players">
      <div className="flex flex-wrap gap-3">
        {[280, 220, 340, 160].map((w) => (
          <div key={w} className="h-[62px] rounded bg-surface motion-safe:animate-pulse" style={{ width: w }} />
        ))}
      </div>
      <div className="mt-4 rounded border border-line bg-surface">
        <div className="h-12 border-b border-line" />
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-0">
            <div className="h-4 w-48 rounded-sm bg-surface-2 motion-safe:animate-pulse" />
            <div className="h-4 flex-1 rounded-sm bg-surface-2 motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
