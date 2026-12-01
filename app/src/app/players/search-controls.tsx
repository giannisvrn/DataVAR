"use client";

import { ArrowDown, ArrowUp, ChevronDown, LoaderCircle, Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import type { Competition } from "@/lib/players";
import { MINUTE_OPTIONS, POSITIONS } from "@/lib/metrics";
import { DEFAULT_FILTERS, toQueryString, type SearchFilters, type SortKey } from "@/lib/search-params";
import { cn } from "@/lib/cn";

type Ctx = {
  filters: SearchFilters;
  pending: boolean;
  update: (patch: Partial<SearchFilters>) => void;
};

const SearchCtx = createContext<Ctx | null>(null);

function useSearch() {
  const ctx = useContext(SearchCtx);
  if (!ctx) throw new Error("useSearch must be used inside <SearchFrame>");
  return ctx;
}

/** Holds the current filters and routes every change through one transition,
 *  so the table can dim while the server renders the next result set. */
export function SearchFrame({ filters, children }: { filters: SearchFilters; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const update = useCallback(
    (patch: Partial<SearchFilters>) => {
      const next = { ...filters, page: 1, ...patch };
      startTransition(() => router.replace(`${pathname}${toQueryString(next)}`, { scroll: false }));
    },
    [filters, pathname, router],
  );

  return <SearchCtx.Provider value={{ filters, pending, update }}>{children}</SearchCtx.Provider>;
}

const label = "caps mb-1.5 block text-[12px] font-semibold text-ink-3";
const control =
  "h-10 rounded border border-line bg-surface text-sm text-ink transition-colors duration-150 hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent-soft";

export function SearchControls({ competitions }: { competitions: Competition[] }) {
  const { filters, update } = useSearch();
  const isDefault = toQueryString({ ...filters, page: 1 }) === "";

  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
      <SearchInput />

      <div className="min-w-0">
        <label htmlFor="comp" className={label}>
          Competition
        </label>
        <div className="relative">
          <select
            id="comp"
            value={filters.comp}
            onChange={(e) => update({ comp: e.target.value })}
            className={cn(control, "w-[240px] max-w-full cursor-pointer appearance-none pr-9 pl-3")}
          >
            <option value="">All competitions</option>
            {competitions.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
                {c.hasPercentiles ? "" : " (no percentiles)"}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
        </div>
      </div>

      <fieldset className="min-w-0">
        <legend className={label}>Position</legend>
        <div className="flex flex-wrap gap-1 sm:gap-1.5">
          {[{ value: "", short: "All" }, ...POSITIONS].map((p) => (
            <button
              key={p.value || "all"}
              type="button"
              aria-pressed={filters.pos === p.value}
              title={p.value || "All positions"}
              onClick={() => update({ pos: p.value })}
              className="caps h-10 min-w-10 cursor-pointer rounded border border-line bg-surface px-2.5 text-[13.5px] sm:min-w-11 sm:px-3 font-semibold text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-ink"
            >
              {p.short}
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="min" className={label}>
          Minutes played
        </label>
        <div className="relative">
          <select
            id="min"
            value={filters.min}
            onChange={(e) => update({ min: Number(e.target.value) })}
            className={cn(control, "w-[140px] cursor-pointer appearance-none pr-9 pl-3")}
          >
            {MINUTE_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? "Any" : `${m}+`}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
        </div>
      </div>

      {!isDefault && <ClearFilters />}
    </div>
  );
}

function SearchInput() {
  const { filters, update } = useSearch();
  const [value, setValue] = useState(filters.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Follow the URL when it changes from elsewhere (clear filters, back button),
  // but never overwrite what the user is typing.
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setValue(filters.q);
  }, [filters.q]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const push = (q: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (q.trim() !== filters.q) update({ q: q.trim() });
    }, 300);
  };

  return (
    <div className="w-full min-w-0 sm:w-[280px]">
      <label htmlFor="q" className={label}>
        Player or club
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
        <input
          ref={inputRef}
          id="q"
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. Kanté or Leicester"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            push(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (timer.current) clearTimeout(timer.current);
              update({ q: value.trim() });
            }
          }}
          className={cn(control, "w-full pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden")}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setValue("");
              if (timer.current) clearTimeout(timer.current);
              update({ q: "" });
              inputRef.current?.focus();
            }}
            className="absolute top-1/2 right-1 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink"
          >
            <X aria-hidden className="size-4" strokeWidth={1.8} />
          </button>
        )}
      </div>
    </div>
  );
}

export function ClearFilters() {
  const { update } = useSearch();
  return (
    <button
      type="button"
      onClick={() => update({ ...DEFAULT_FILTERS })}
      className="caps inline-flex h-10 cursor-pointer items-center gap-1.5 rounded px-3 text-[13.5px] font-semibold text-accent-text transition-colors duration-150 hover:bg-accent-soft"
    >
      <X aria-hidden className="size-4" strokeWidth={1.8} />
      Clear filters
    </button>
  );
}

export function ResultCount({ text }: { text: string }) {
  const { pending } = useSearch();
  return (
    <p className="tnum flex items-center gap-2 text-sm text-ink-3" aria-live="polite">
      {pending && <LoaderCircle aria-hidden className="size-4 text-accent motion-safe:animate-spin" strokeWidth={1.8} />}
      {pending ? "Updating…" : text}
    </p>
  );
}

export function PendingRegion({ children }: { children: React.ReactNode }) {
  const { pending } = useSearch();
  return (
    <div aria-busy={pending} className={cn("transition-opacity duration-150", pending && "opacity-55")}>
      {children}
    </div>
  );
}

export function SortHeader({
  sortKey,
  label: text,
  title,
  color,
  align = "right",
  sticky = false,
}: {
  sortKey: SortKey;
  label: string;
  title?: string;
  color?: string;
  align?: "left" | "right";
  sticky?: boolean;
}) {
  const { filters, update } = useSearch();
  const active = filters.sort === sortKey;
  // Names read best A to Z; numbers read best high to low.
  const firstDir = sortKey === "name" ? "asc" : "desc";
  const nextDir = active ? (filters.dir === "asc" ? "desc" : "asc") : firstDir;
  const Arrow = filters.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <th
      scope="col"
      aria-sort={active ? (filters.dir === "asc" ? "ascending" : "descending") : "none"}
      className={cn("px-1.5 py-1.5 whitespace-nowrap", sticky && "sticky left-0 z-10 bg-surface", align === "right" ? "text-right" : "text-left")}
    >
      <button
        type="button"
        title={title}
        onClick={() => update({ sort: sortKey, dir: nextDir })}
        className={cn(
          "caps inline-flex h-8 cursor-pointer items-center gap-1.5 rounded px-1.5 text-[12px] font-semibold transition-colors duration-150 hover:bg-surface-2 hover:text-ink",
          active ? "text-ink" : "text-ink-3",
          align === "right" && "flex-row-reverse",
        )}
      >
        {color && <span aria-hidden className="size-2 rounded-[2px]" style={{ background: color }} />}
        {text}
        <Arrow aria-hidden className={cn("size-3.5", !active && "invisible")} strokeWidth={2} />
      </button>
    </th>
  );
}
