import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Suspense } from "react";
import {
  MATCH_PAGE_SIZE,
  listMatchCompetitions,
  listMatches,
  matchQueryString,
  parseMatchFilters,
  type MatchSummary,
} from "@/lib/matches";
import { MatchFiltersForm } from "./match-filters";

export const metadata: Metadata = { title: "Matches" };

const nf = new Intl.NumberFormat("en-GB");
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function MatchesPage({ searchParams }: PageProps<"/matches">) {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="caps text-4xl leading-none font-bold sm:text-5xl">Matches</h1>
        <p className="mt-3 max-w-[72ch] text-ink-2">
          Every match in the warehouse. StatsBomb matches have event data, so they get an xG timeline and shot map.
          SkillCorner and Metrica matches have tracking data, so they get replays of key moments and physical numbers.
        </p>
      </header>
      <Suspense fallback={<ListSkeleton />}>
        <MatchList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function MatchList({ searchParams }: { searchParams: PageProps<"/matches">["searchParams"] }) {
  const filters = parseMatchFilters(await searchParams);
  const [competitions, { rows, total }] = await Promise.all([listMatchCompetitions(), listMatches(filters)]);
  const pages = Math.max(1, Math.ceil(total / MATCH_PAGE_SIZE));
  const from = total ? (filters.page - 1) * MATCH_PAGE_SIZE + 1 : 0;
  const to = Math.min(filters.page * MATCH_PAGE_SIZE, total);

  return (
    <>
      <MatchFiltersForm filters={filters} competitions={competitions} />
      <section aria-labelledby="matches-h" className="mt-4 rounded border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id="matches-h" className="caps text-[15px] font-bold">
            Results
          </h2>
          <p className="tnum text-sm text-ink-3">{total ? `${nf.format(from)}–${nf.format(to)} of ${nf.format(total)} matches` : "No matches"}</p>
        </div>
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map((m) => (
              <MatchRow key={m.slug} m={m} />
            ))}
          </ul>
        ) : (
          <div className="px-4 py-14 text-center">
            <p className="caps text-xl font-semibold">No matches found</p>
            <p className="mt-2 text-sm text-ink-2">Try another team name or competition.</p>
          </div>
        )}
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
            {filters.page > 1 ? (
              <Link href={`/matches${matchQueryString({ ...filters, page: filters.page - 1 })}`} className="caps inline-flex h-9 items-center gap-1.5 rounded border border-line px-3 text-[13px] font-semibold hover:bg-surface-2">
                <ChevronLeft aria-hidden className="size-4" strokeWidth={1.8} /> Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="tnum text-xs text-ink-3">
              Page {filters.page} of {pages}
            </span>
            {filters.page < pages ? (
              <Link href={`/matches${matchQueryString({ ...filters, page: filters.page + 1 })}`} className="caps inline-flex h-9 items-center gap-1.5 rounded border border-line px-3 text-[13px] font-semibold hover:bg-surface-2">
                Next <ChevronRight aria-hidden className="size-4" strokeWidth={1.8} />
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "accent" | "muted" }) {
  return (
    <span
      className={
        tone === "accent"
          ? "caps rounded-sm bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-bold text-accent-text"
          : "caps rounded-sm border border-line px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-3"
      }
    >
      {children}
    </span>
  );
}

function MatchRow({ m }: { m: MatchSummary }) {
  const score = m.home_score != null && m.away_score != null ? `${m.home_score} – ${m.away_score}` : "v";
  return (
    <li>
      <Link
        href={`/matches/${m.slug}`}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 hover:bg-surface-2 md:grid-cols-[150px_minmax(0,1fr)_auto_minmax(0,1fr)_120px_auto]"
      >
        <span className="text-xs text-ink-3 md:order-none">
          <span className="block">{m.match_date ? day.format(new Date(`${m.match_date}T00:00:00Z`)) : "Date unknown"}</span>
          <span className="block truncate">{m.competition}</span>
        </span>
        <span className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 md:contents">
          <span className="truncate text-right font-medium md:col-auto">{m.home_team ?? "Home"}</span>
          <span className="font-display tnum min-w-16 rounded bg-surface-2 px-2 py-0.5 text-center text-[18px] font-bold">{score}</span>
          <span className="truncate font-medium">{m.away_team ?? "Away"}</span>
        </span>
        <span className="tnum hidden text-right text-xs text-ink-3 md:block">
          {m.home_xg != null && m.away_xg != null ? `xG ${m.home_xg.toFixed(1)} – ${m.away_xg.toFixed(1)}` : ""}
        </span>
        <span className="col-start-2 row-start-1 flex justify-end gap-1 md:col-auto md:row-auto">
          {m.has_tracking && <Badge tone="accent">Tracking</Badge>}
          {m.has_360 && <Badge tone="muted">360</Badge>}
          {!m.has_event_data && !m.has_tracking && <Badge tone="muted">No data</Badge>}
        </span>
      </Link>
    </li>
  );
}

function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading matches">
      <div className="h-[62px] w-full max-w-[720px] rounded bg-surface motion-safe:animate-pulse" />
      <div className="mt-4 rounded border border-line bg-surface">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-0">
            <div className="h-4 w-28 rounded-sm bg-surface-2 motion-safe:animate-pulse" />
            <div className="h-4 flex-1 rounded-sm bg-surface-2 motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
