import type { MatchRow } from "@/lib/profile";
import { ChartTooltip } from "./chart-tooltip";

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const month = new Intl.DateTimeFormat("en-GB", { month: "short" });

/** One bar per match: total VAEP in that match. Negative matches hang below the zero line. */
export function VaepByMatch({ matches }: { matches: MatchRow[] }) {
  const values = matches.map((m) => m.vaep ?? 0);
  const max = Math.max(0.1, ...values);
  const min = Math.min(0, ...values);
  const range = max - min;
  const zero = (-min / range) * 100; // % from the bottom
  const avg = values.reduce((a, v) => a + v, 0) / Math.max(1, values.length);
  const avgPos = ((avg - min) / range) * 100;

  // Month labels at the first match of each month, skipped when too close to the previous label.
  const minGap = Math.max(2, Math.ceil(matches.length / 14));
  const labels: string[] = [];
  for (let i = 0, last = -Infinity; i < matches.length; i++) {
    const d = new Date(matches[i].match_date);
    const prev = i > 0 ? new Date(matches[i - 1].match_date) : null;
    const newMonth = !prev || prev.getMonth() !== d.getMonth();
    if (newMonth && i - last >= minGap) {
      labels.push(month.format(d));
      last = i;
    } else {
      labels.push("");
    }
  }

  return (
    <div>
      <ChartTooltip>
        <div
          className="relative h-44"
          role="img"
          aria-label={`VAEP by match across ${matches.length} matches. Highest ${max.toFixed(2)}, average ${avg.toFixed(2)}.`}
        >
          <div className="absolute inset-x-0 border-t border-line" style={{ bottom: `${zero}%` }} />
          <div
            className="absolute inset-x-0 border-t border-dashed border-ink-3/70"
            style={{ bottom: `${avgPos}%` }}
            aria-hidden
          />
          <div className="absolute inset-0 flex gap-[2px]">
            {matches.map((m, i) => {
              const v = m.vaep ?? 0;
              const h = (Math.abs(v) / range) * 100;
              const tip = `${date.format(new Date(m.match_date))} · ${m.is_home ? "vs" : "at"} ${m.opponent ?? "unknown"} · ${Math.round(m.minutes)} min · VAEP ${v.toFixed(2)}${m.goals ? ` · ${m.goals} goal${m.goals > 1 ? "s" : ""}` : ""}`;
              return (
                <div key={i} data-tip={tip} className="group relative h-full max-w-7 min-w-0 flex-1 cursor-default">
                  <div
                    className="absolute inset-x-0 rounded-[1px] transition-opacity duration-150 group-hover:opacity-80"
                    style={
                      v >= 0
                        ? { bottom: `${zero}%`, height: `max(${h}%, 1px)`, background: "var(--accent)" }
                        : { top: `${100 - zero}%`, height: `max(${h}%, 1px)`, background: "var(--bad)" }
                    }
                  />
                  {m.goals > 0 && (
                    <div
                      className="absolute left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-ink"
                      style={{ bottom: `calc(${zero + (v > 0 ? h : 0)}% + 4px)` }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </ChartTooltip>
      <div className="mt-2 flex gap-[2px] text-[11px] text-ink-3" aria-hidden>
        {labels.map((l, i) => (
          <div key={i} className="relative max-w-7 min-w-0 flex-1">
            {l && <span className="absolute left-0 whitespace-nowrap">{l}</span>}
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-[2px] bg-accent" /> VAEP in the match
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-[2px] bg-bad" /> Negative
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-1.5 rounded-full bg-ink" /> Scored
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block w-4 border-t border-dashed border-ink-3" /> Season average {avg.toFixed(2)}
        </span>
      </div>
    </div>
  );
}
