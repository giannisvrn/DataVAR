"use client";

import { LoaderCircle, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { compareHref } from "@/lib/compare-params";
import { positionShort } from "@/lib/metrics";
import type { PlayerHit } from "@/lib/players";
import { cn } from "@/lib/cn";

const nf = new Intl.NumberFormat("en-GB");

/** Combobox that adds a player-season to the comparison. */
export function PlayerPicker({ current, autoFocus = false }: { current: string[]; autoFocus?: boolean }) {
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PlayerHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/player-search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        const body = (await res.json()) as { players: PlayerHit[]; error?: string };
        setHits(body.players);
        setError(body.error ?? null);
        setActive(0);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setError("Search failed. Try again.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const choose = (hit: PlayerHit | undefined) => {
    if (!hit || current.includes(hit.slug)) return;
    setOpen(false);
    setQ("");
    setHits([]);
    startTransition(() => router.push(compareHref([...current, hit.slug]), { scroll: false }));
  };

  const term = q.trim();
  const showList = open && term.length >= 2;

  return (
    <div className="relative">
      <label htmlFor={`${id}-input`} className="caps mb-1.5 block text-[12px] font-semibold text-ink-3">
        Add a player
      </label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" strokeWidth={1.8} />
        <input
          ref={inputRef}
          id={`${id}-input`}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && hits[active] ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          placeholder="Name, e.g. Modrić"
          value={q}
          disabled={pending}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            if (e.target.value.trim().length < 2) setHits([]);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter" && showList) {
              e.preventDefault();
              choose(hits[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="h-10 w-full rounded border border-line bg-surface pr-9 pl-9 text-sm text-ink transition-colors duration-150 placeholder:text-ink-3 hover:border-ink-3 focus-visible:border-accent focus-visible:ring-3 focus-visible:ring-accent-soft focus-visible:outline-none disabled:opacity-60"
        />
        {(loading || pending) && (
          <LoaderCircle aria-hidden className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-accent motion-safe:animate-spin" strokeWidth={1.8} />
        )}
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Matching players"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-[340px] overflow-y-auto rounded border border-line bg-surface py-1 shadow-xl shadow-black/30"
        >
          {hits.map((h, i) => {
            const added = current.includes(h.slug);
            return (
              <li
                key={h.slug}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={added}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(h)}
                className={cn(
                  "grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2",
                  i === active && "bg-surface-2",
                  added && "cursor-default opacity-50",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{h.name}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {h.team ?? "Unknown team"} · {h.competition}
                  </span>
                </span>
                <span className="text-right text-xs text-ink-3">
                  {added ? (
                    "Added"
                  ) : (
                    <>
                      <span className="caps block text-[12px] font-semibold text-ink-2">{positionShort(h.position)}</span>
                      <span className="tnum">{nf.format(Math.round(h.minutes))} min</span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
          {!loading && !hits.length && (
            <li role="presentation" className="px-3 py-3 text-sm text-ink-3">
              {error ?? `No players match “${term}”.`}
            </li>
          )}
          {loading && !hits.length && (
            <li role="presentation" className="px-3 py-3 text-sm text-ink-3">
              Searching…
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
