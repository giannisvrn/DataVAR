"use client";

import { ChevronDown, Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import type { MatchFilters } from "@/lib/matches";

const label = "caps mb-1.5 block text-[12px] font-semibold text-ink-3";
const control =
  "h-10 rounded border border-line bg-surface text-sm text-ink transition-colors duration-150 hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-accent-soft";

function query(f: MatchFilters) {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.comp) p.set("comp", f.comp);
  if (f.tracking) p.set("tracking", "1");
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function MatchFiltersForm({
  filters,
  competitions,
}: {
  filters: MatchFilters;
  competitions: { key: string; label: string; matches: number; tracking: boolean }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const update = (patch: Partial<MatchFilters>) => {
    const next = { ...filters, page: 1, ...patch };
    startTransition(() => router.replace(`${pathname}${query(next)}`, { scroll: false }));
  };

  useEffect(() => {
    if (document.activeElement !== input.current) setQ(filters.q);
  }, [filters.q]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <div className={cn("flex flex-wrap items-end gap-x-4 gap-y-3 transition-opacity duration-150", pending && "opacity-70")} aria-busy={pending}>
      <div className="w-full min-w-0 sm:w-[280px]">
        <label htmlFor="match-q" className={label}>
          Team
        </label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
          <input
            ref={input}
            id="match-q"
            type="search"
            autoComplete="off"
            placeholder="e.g. Leicester or Auckland"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (timer.current) clearTimeout(timer.current);
              const v = e.target.value.trim();
              timer.current = setTimeout(() => v !== filters.q && update({ q: v }), 300);
            }}
            className={cn(control, "w-full pr-3 pl-9")}
          />
        </div>
      </div>
      <div className="min-w-0">
        <label htmlFor="match-comp" className={label}>
          Competition
        </label>
        <div className="relative">
          <select
            id="match-comp"
            value={filters.comp}
            onChange={(e) => update({ comp: e.target.value })}
            className={cn(control, "w-[260px] max-w-full cursor-pointer appearance-none pr-9 pl-3")}
          >
            <option value="">All competitions</option>
            {competitions.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label} ({c.matches}){c.tracking ? ", tracking" : ""}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
        </div>
      </div>
      <button
        type="button"
        aria-pressed={filters.tracking}
        onClick={() => update({ tracking: !filters.tracking })}
        className="caps h-10 cursor-pointer rounded border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-ink"
      >
        With tracking only
      </button>
    </div>
  );
}
