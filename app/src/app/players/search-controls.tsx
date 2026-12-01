"use client";

import { ArrowDown, ArrowUp, Check, ChevronDown, Columns2, LoaderCircle, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import type { Competition } from "@/lib/players";
import { GROUP_COLOR, GROUP_NAME, METRICS, MINUTE_OPTIONS, POSITIONS, ordinal, type MetricGroup, type MetricKey } from "@/lib/metrics";
import {
  DEFAULT_FILTERS,
  MAX_METRIC_FILTERS,
  PCT_PRESETS,
  toQueryString,
  type MetricFilter,
  type SearchFilters,
  type SortKey,
} from "@/lib/search-params";
import { cn } from "@/lib/cn";
import { MAX_COMPARE, compareHref } from "@/lib/compare-params";

type Picked = { slug: string; name: string };

type Ctx = {
  filters: SearchFilters;
  pending: boolean;
  update: (patch: Partial<SearchFilters>) => void;
  picked: Picked[];
  toggle: (p: Picked) => void;
  clearPicked: () => void;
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
  // Kept across filter changes, so players can be picked from several searches.
  const [picked, setPicked] = useState<Picked[]>([]);
  const toggle = useCallback(
    (p: Picked) =>
      setPicked((cur) =>
        cur.some((x) => x.slug === p.slug)
          ? cur.filter((x) => x.slug !== p.slug)
          : cur.length < MAX_COMPARE
            ? [...cur, p]
            : cur,
      ),
    [],
  );

  const update = useCallback(
    (patch: Partial<SearchFilters>) => {
      const next = { ...filters, page: 1, ...patch };
      startTransition(() => router.replace(`${pathname}${toQueryString(next)}`, { scroll: false }));
    },
    [filters, pathname, router],
  );

  return (
    <SearchCtx.Provider value={{ filters, pending, update, picked, toggle, clearPicked: () => setPicked([]) }}>
      {children}
    </SearchCtx.Provider>
  );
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

      <MetricFilters showClear={!isDefault} />
    </div>
  );
}

const GROUP_ORDER: MetricGroup[] = [1, 2, 3, 4, 0];
const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

function filterLabel(m: MetricFilter) {
  const def = METRICS[m.key];
  if (m.mode === "pct") return `${def.short} ≥ ${ordinal(m.min)} pct`;
  return "unit" in def ? `${def.short} ≥ ${m.min}%` : `${def.short} ≥ ${m.min} per 90`;
}

/** Active metric filters as chips, plus a popover to add or edit one. */
function MetricFilters({ showClear }: { showClear: boolean }) {
  const { filters, update } = useSearch();
  const [editing, setEditing] = useState<MetricKey | "new" | null>(null);

  // Adding appends; editing replaces in place. Either way one filter per metric.
  const save = (next: MetricFilter, replacing: MetricKey | "new") => {
    const metrics =
      replacing === "new"
        ? [...filters.metrics.filter((m) => m.key !== next.key), next]
        : filters.metrics.filter((m) => m.key !== next.key || m.key === replacing).map((m) => (m.key === replacing ? next : m));
    update({ metrics: metrics.slice(0, MAX_METRIC_FILTERS) });
    setEditing(null);
  };

  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <span className="caps flex items-center gap-1.5 text-[12px] font-semibold text-ink-3">
        <SlidersHorizontal aria-hidden className="size-3.5" strokeWidth={1.8} />
        Metric filters
      </span>
      {filters.metrics.map((m) => (
        <span key={m.key} className="relative">
          <span className="flex h-8 items-center rounded border border-accent/60 bg-accent-soft text-[13px] text-ink">
            <button
              type="button"
              onClick={() => setEditing(editing === m.key ? null : m.key)}
              aria-expanded={editing === m.key}
              title={`Edit: ${METRICS[m.key].label}`}
              className="flex h-full cursor-pointer items-center gap-2 rounded-l pr-1.5 pl-2.5 hover:bg-accent/10"
            >
              <i aria-hidden className="inline-block size-2 rounded-[2px]" style={{ background: GROUP_COLOR[METRICS[m.key].group] }} />
              <span className="tnum">{filterLabel(m)}</span>
            </button>
            <button
              type="button"
              aria-label={`Remove filter: ${filterLabel(m)}`}
              onClick={() => update({ metrics: filters.metrics.filter((x) => x.key !== m.key) })}
              className="grid h-full w-7 cursor-pointer place-items-center rounded-r text-ink-3 hover:bg-accent/10 hover:text-ink"
            >
              <X aria-hidden className="size-3.5" strokeWidth={2} />
            </button>
          </span>
          {editing === m.key && (
            <MetricFilterPopover initial={m} taken={filters.metrics.map((x) => x.key)} onCancel={() => setEditing(null)} onSave={(next) => save(next, m.key)} />
          )}
        </span>
      ))}
      {filters.metrics.length < MAX_METRIC_FILTERS ? (
        <span className="relative">
          <button
            type="button"
            onClick={() => setEditing(editing === "new" ? null : "new")}
            aria-expanded={editing === "new"}
            className="caps flex h-8 cursor-pointer items-center gap-1.5 rounded border border-dashed border-line px-2.5 text-[12.5px] font-semibold text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink"
          >
            <Plus aria-hidden className="size-3.5" strokeWidth={2} />
            Add metric filter
          </button>
          {editing === "new" && (
            <MetricFilterPopover taken={filters.metrics.map((x) => x.key)} onCancel={() => setEditing(null)} onSave={(next) => save(next, "new")} />
          )}
        </span>
      ) : (
        <span className="text-xs text-ink-3">Up to {MAX_METRIC_FILTERS} metric filters</span>
      )}
      {showClear && (
        <span className="sm:ml-auto">
          <ClearFilters />
        </span>
      )}
    </div>
  );
}

function MetricFilterPopover({
  initial,
  taken,
  onCancel,
  onSave,
}: {
  initial?: MetricFilter;
  taken: MetricKey[];
  onCancel: () => void;
  onSave: (m: MetricFilter) => void;
}) {
  const firstFree = METRIC_KEYS.find((k) => !taken.includes(k)) ?? "vaep_per90";
  const [key, setKey] = useState<MetricKey>(initial?.key ?? firstFree);
  const [mode, setMode] = useState<"pct" | "value">(initial?.mode ?? "pct");
  const [pct, setPct] = useState<number>(initial?.mode === "pct" ? initial.min : 90);
  const [value, setValue] = useState<string>(initial?.mode === "value" ? String(initial.min) : "");
  const panelRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  // Latest onCancel without re-running the effects below on every parent render.
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    cancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    selectRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      const wrapper = panelRef.current?.parentElement;
      if (wrapper && !wrapper.contains(e.target as Node)) cancelRef.current();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const num = Number(value);
  const valueOk = value.trim() !== "" && Number.isFinite(num) && Math.abs(num) <= 1000;
  const isPctUnit = "unit" in METRICS[key];
  const ready = mode === "pct" || valueOk;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={initial ? "Edit metric filter" : "Add a metric filter"}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
          (panelRef.current?.parentElement?.querySelector("button") as HTMLButtonElement | null)?.focus();
        }
      }}
      className="absolute top-full left-0 z-30 mt-2 w-[min(320px,calc(100vw-32px))] rounded border border-line bg-surface p-4 shadow-2xl shadow-black/40"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          onSave(mode === "pct" ? { key, mode, min: pct } : { key, mode, min: Math.round(num * 1000) / 1000 });
        }}
        className="flex flex-col gap-4"
      >
        <div>
          <label htmlFor="mf-metric" className={label}>
            Metric
          </label>
          <div className="relative">
            <select
              ref={selectRef}
              id="mf-metric"
              value={key}
              onChange={(e) => setKey(e.target.value as MetricKey)}
              className={cn(control, "w-full cursor-pointer appearance-none pr-9 pl-3")}
            >
              {GROUP_ORDER.map((g) => (
                <optgroup key={g} label={g === 0 ? "Overall" : GROUP_NAME[g]}>
                  {METRIC_KEYS.filter((k) => METRICS[k].group === g).map((k) => (
                    <option key={k} value={k} disabled={taken.includes(k) && k !== initial?.key}>
                      {METRICS[k].label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
          </div>
        </div>

        <fieldset>
          <legend className={label}>Keep players with</legend>
          <div className="grid grid-cols-2 rounded border border-line p-0.5" role="radiogroup">
            {(["pct", "value"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className="h-8 cursor-pointer rounded-sm text-[13px] text-ink-2 transition-colors duration-150 aria-checked:bg-surface-2 aria-checked:font-medium aria-checked:text-ink"
              >
                {m === "pct" ? "A percentile of" : isPctUnit ? "A rate of" : "A per-90 value of"}
              </button>
            ))}
          </div>
        </fieldset>

        {mode === "pct" ? (
          <fieldset>
            <legend className="sr-only">Percentile threshold</legend>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup">
              {PCT_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={pct === p}
                  onClick={() => setPct(p)}
                  className="flex h-10 cursor-pointer flex-col items-start justify-center rounded border border-line px-2.5 text-left transition-colors duration-150 hover:border-ink-3 aria-checked:border-accent aria-checked:bg-accent-soft"
                >
                  <span className="text-[13px] leading-tight font-medium">{p === 50 ? "Top half" : `Top ${100 - p}%`}</span>
                  <span className="tnum text-[11px] leading-tight text-ink-3">{ordinal(p)} percentile or higher</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-3">Only players in the 2015/16 percentile pool have percentiles.</p>
          </fieldset>
        ) : (
          <div>
            <label htmlFor="mf-value" className={label}>
              At least {isPctUnit ? "(%)" : "(per 90)"}
            </label>
            <input
              id="mf-value"
              type="number"
              inputMode="decimal"
              step={isPctUnit ? 1 : 0.01}
              placeholder={isPctUnit ? "e.g. 85" : "e.g. 0.25"}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={cn(control, "tnum w-full px-3")}
            />
            <p className="mt-2 text-xs text-ink-3">Works for every competition, including those without percentiles.</p>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="caps h-9 cursor-pointer rounded px-3 text-[13px] font-semibold text-ink-3 hover:bg-surface-2 hover:text-ink">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!ready}
            className="caps h-9 cursor-pointer rounded bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-[filter] duration-150 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {initial ? "Update" : "Add filter"}
          </button>
        </div>
      </form>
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
  highlighted = false,
}: {
  sortKey: SortKey;
  label: string;
  title?: string;
  color?: string;
  align?: "left" | "right";
  sticky?: boolean;
  highlighted?: boolean;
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
      className={cn(
        "px-1.5 py-1.5 whitespace-nowrap",
        sticky && "sticky left-0 z-10 bg-surface",
        highlighted && "bg-accent-soft/40",
        align === "right" ? "text-right" : "text-left",
      )}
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

export function CompareCheckbox({ slug, name }: { slug: string; name: string }) {
  const { picked, toggle } = useSearch();
  const on = picked.some((p) => p.slug === slug);
  const full = !on && picked.length >= MAX_COMPARE;
  return (
    <label
      className={cn("grid size-8 place-items-center rounded", full ? "cursor-not-allowed" : "cursor-pointer hover:bg-surface-2")}
      title={full ? `You can compare up to ${MAX_COMPARE} players` : on ? "Remove from comparison" : "Add to comparison"}
    >
      <input
        type="checkbox"
        checked={on}
        disabled={full}
        onChange={() => toggle({ slug, name })}
        aria-label={`Compare ${name}`}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className="grid size-[18px] place-items-center rounded-sm border border-ink-3 transition-colors duration-150 peer-checked:border-accent peer-checked:bg-accent peer-disabled:opacity-40 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent"
      >
        {on && <Check className="size-3.5 text-accent-ink" strokeWidth={3} />}
      </span>
    </label>
  );
}

export function CompareBar() {
  const { picked, toggle, clearPicked } = useSearch();
  if (!picked.length) return null;
  return (
    <div
      role="region"
      aria-label="Players to compare"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(16px,env(safe-area-inset-bottom))] lg:left-[224px]"
    >
      <div className="flex w-full max-w-[760px] flex-wrap items-center gap-2 rounded border border-line bg-surface-2 p-2 pl-3 shadow-2xl shadow-black/40">
        <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {picked.map((p, i) => (
            <li key={p.slug} className="flex items-center gap-1.5 rounded-sm border border-line bg-surface py-1 pr-1 pl-2 text-sm">
              <i aria-hidden className="inline-block size-2 rounded-full" style={{ background: `var(--p${i + 1})` }} />
              <span className="max-w-[160px] truncate">{p.name}</span>
              <button
                type="button"
                onClick={() => toggle(p)}
                aria-label={`Remove ${p.name}`}
                className="grid size-6 cursor-pointer place-items-center rounded-sm text-ink-3 hover:bg-surface-2 hover:text-ink"
              >
                <X aria-hidden className="size-3.5" strokeWidth={2} />
              </button>
            </li>
          ))}
          {picked.length < 2 && <li className="self-center text-xs text-ink-3">Pick one more to compare</li>}
        </ul>
        <button
          type="button"
          onClick={clearPicked}
          className="caps h-9 cursor-pointer rounded px-3 text-[13px] font-semibold text-ink-3 hover:bg-surface hover:text-ink"
        >
          Clear
        </button>
        <Link
          href={compareHref(picked.map((p) => p.slug))}
          aria-disabled={picked.length < 2}
          className={cn(
            "caps inline-flex h-9 items-center gap-2 rounded bg-accent px-4 text-[13.5px] font-semibold text-accent-ink transition-[filter] duration-150 hover:brightness-110",
            picked.length < 2 && "pointer-events-none opacity-45",
          )}
        >
          <Columns2 aria-hidden className="size-4" strokeWidth={1.8} />
          Compare {picked.length}
        </Link>
      </div>
    </div>
  );
}
