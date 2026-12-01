import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { Radar } from "@/components/charts/radar";
import { ShotMap } from "@/components/charts/shot-map";
import { cn } from "@/lib/cn";
import { MAX_COMPARE, PLAYER_COLORS, compareHref, parseCompareSlugs } from "@/lib/compare-params";
import { METRICS, TEMPLATES, formatMetric, positionShort, type MetricKey } from "@/lib/metrics";
import { getPlayerSeason, getShots, type PlayerSeason } from "@/lib/profile";
import { PlayerPicker } from "./player-picker";

const nf = new Intl.NumberFormat("en-GB");

const SUGGESTIONS: { label: string; note: string; slugs: string[] }[] = [
  { label: "Messi and Neymar", note: "La Liga 2015/16", slugs: ["statsbomb-5503-statsbomb-11-27", "statsbomb-4320-statsbomb-11-27"] },
  { label: "Kanté and Gueye", note: "Premier League 2015/16", slugs: ["statsbomb-3961-statsbomb-2-27", "statsbomb-3436-statsbomb-2-27"] },
  {
    label: "Kane, Vardy and Higuaín",
    note: "Strikers across two leagues",
    slugs: ["statsbomb-10955-statsbomb-2-27", "statsbomb-10960-statsbomb-2-27", "statsbomb-5497-statsbomb-12-27"],
  },
  { label: "Kroos and Modrić", note: "Real Madrid's midfield", slugs: ["statsbomb-5574-statsbomb-11-27", "statsbomb-5463-statsbomb-11-27"] },
  { label: "Mahrez and Payet", note: "Premier League 2015/16", slugs: ["statsbomb-3814-statsbomb-2-27", "statsbomb-3491-statsbomb-2-27"] },
];

export async function CompareView({ searchParams }: { searchParams: PageProps<"/compare">["searchParams"] }) {
  const slugs = parseCompareSlugs(await searchParams);
  const found = await Promise.all(slugs.map((s) => getPlayerSeason(s)));
  const players = found.filter((p): p is PlayerSeason => p != null);
  const kept = players.map((p) => p.slug);
  const missing = slugs.length - players.length;
  const shots = await Promise.all(players.map((p) => getShots(p.player_key, p.competition_season_key)));

  const lead = players[0];
  const keys: MetricKey[] = lead ? [...(TEMPLATES[lead.position] ?? TEMPLATES["Central midfield"]), "vaep_per90"] : [];
  const mixed = new Set(players.map((p) => p.position)).size > 1;
  const withPct = players.filter((p) => p.vaep_per90_pct != null);

  return (
    <div className="flex flex-col gap-4">
      {missing > 0 && (
        <p role="status" className="rounded border border-line bg-surface px-4 py-3 text-sm text-ink-2">
          {missing === 1 ? "One player in this link wasn't found" : `${missing} players in this link weren't found`}, probably
          from an older build of the data.{" "}
          <Link href={compareHref(kept)} className="text-accent-text underline-offset-2 hover:underline">
            Tidy the link
          </Link>
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {players.map((p, i) => (
          <PlayerSlot key={p.slug} p={p} color={PLAYER_COLORS[i]} removeHref={compareHref(kept.filter((s) => s !== p.slug))} />
        ))}
        {players.length < MAX_COMPARE && (
          <section className="flex min-h-[180px] flex-col justify-center rounded border border-dashed border-line bg-surface/50 p-4 sm:p-5">
            <PlayerPicker current={kept} autoFocus={players.length === 0} />
            <p className="mt-3 text-xs text-ink-3">
              {players.length === 0
                ? "Search by name. Each result is one player in one competition-season."
                : `Add ${MAX_COMPARE - players.length === 1 ? "one more player" : "up to two more players"}.`}
            </p>
          </section>
        )}
      </div>

      {players.length === 0 && <Suggestions />}

      {players.length > 0 && (
        <>
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] xl:items-start">
            <Card
              title="Percentile radar"
              sub={`${positionLabel(lead.position)} template${mixed ? ", each player ranked in their own position" : ""}`}
            >
              {withPct.length ? (
                <>
                  <div className="mx-auto max-w-[560px]">
                    <Radar
                      keys={keys}
                      series={players
                        .map((p, i) => ({ p, color: PLAYER_COLORS[i] }))
                        .filter(({ p }) => p.vaep_per90_pct != null)
                        .map(({ p, color }) => ({
                          name: p.name,
                          color,
                          values: Object.fromEntries(keys.map((k) => [k, { value: p[k], pct: p[`${k}_pct`] }])),
                        }))}
                    />
                  </div>
                  <Legend players={players} />
                  {withPct.length < players.length && (
                    <p className="mt-3 text-xs text-ink-3">
                      Players from competitions outside the 2015/16 percentile pool aren&apos;t on the radar. Their
                      per-90 numbers are in the table.
                    </p>
                  )}
                </>
              ) : (
                <p className="py-10 text-center text-sm text-ink-3">
                  None of these seasons have percentiles. They are calculated for the four big 2015/16 leagues only.
                </p>
              )}
            </Card>

            <Card title="Per 90" sub="Value and percentile; the highest in each row is marked">
              <CompareTable players={players} keys={keys} />
            </Card>
          </div>

          <Card title="Shots" sub="Non-penalty, our own xG model">
            <div className={cn("grid gap-6", players.length === 2 && "md:grid-cols-2", players.length === 3 && "md:grid-cols-3")}>
              {players.map((p, i) => {
                const s = shots[i];
                const xg = s.reduce((a, x) => a + x.xg, 0);
                const goals = s.filter((x) => x.is_goal).length;
                return (
                  <div key={p.slug} className="min-w-0">
                    <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
                      <i aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: PLAYER_COLORS[i] }} />
                      <span className="truncate">{p.name}</span>
                    </h3>
                    <p className="tnum mb-3 flex items-center gap-1.5 text-xs text-ink-3">
                      {s.length} shots · {goals} goals · {xg.toFixed(1)} xG · {s.length ? (xg / s.length).toFixed(2) : "–"} per shot
                    </p>
                    {s.length ? (
                      <div className="mx-auto max-w-[460px]">
                        <ShotMap shots={s} color={PLAYER_COLORS[i]} />
                      </div>
                    ) : (
                      <p className="py-8 text-center text-sm text-ink-3">No non-penalty shots.</p>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function positionLabel(position: string) {
  return position === "Attacking midfield / winger" ? "Attacking midfield and winger" : position;
}

function Card({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded border border-line bg-surface p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="caps text-[15px] font-bold">{title}</h2>
        {sub && <p className="text-xs text-ink-3">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function PlayerSlot({ p, color, removeHref }: { p: PlayerSeason; color: string; removeHref: string }) {
  const stats: [string, string, string][] = [
    ["Minutes", nf.format(Math.round(p.minutes_played)), `${p.matches_played} matches`],
    ["NP goals", String(p.non_penalty_goals), `${(p.npxg ?? 0).toFixed(1)} npxG`],
    ["Assists", String(p.assists), `${(p.xa ?? 0).toFixed(1)} xA`],
    ["VAEP / 90", p.vaep_per90 == null ? "–" : p.vaep_per90.toFixed(2), p.vaep_per90_pct == null ? "no pct." : `${Math.round(p.vaep_per90_pct)} pct.`],
  ];
  return (
    <section className="floodlight relative min-w-0 overflow-hidden rounded border border-line" style={{ boxShadow: `inset 0 3px 0 ${color}` }}>
      <div className="flex items-start gap-3 p-4 pt-5 sm:p-5">
        <div
          className="caps grid h-12 w-11 shrink-0 place-items-center pt-0.5 text-[16px] font-bold text-accent-ink"
          style={{ background: color, clipPath: "polygon(22% 0, 78% 0, 100% 16%, 100% 100%, 0 100%, 0 16%)", borderRadius: 3 }}
          title={p.position}
        >
          {positionShort(p.position).replace(" / ", "/")}
        </div>
        <div className="min-w-0 flex-1">
          <Link href={`/players/${p.slug}`} className="caps block truncate text-[26px] leading-tight font-bold hover:text-accent-text">
            {p.name}
          </Link>
          <p className="truncate text-xs text-ink-3" title={`${p.team ?? "Unknown team"} · ${p.competition}`}>
            {p.team ?? "Unknown team"} · {p.competition}
          </p>
        </div>
        <Link
          href={removeHref}
          scroll={false}
          aria-label={`Remove ${p.name}`}
          title="Remove"
          className="-mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
        >
          <X aria-hidden className="size-4" strokeWidth={1.8} />
        </Link>
      </div>
      <dl className="grid grid-cols-4 border-t border-line">
        {stats.map(([l, v, sub]) => (
          <div key={l} className="min-w-0 px-3 py-2.5 sm:px-4">
            <dt className="caps truncate text-[10.5px] font-semibold text-ink-3">{l}</dt>
            <dd className="font-display tnum text-[22px] leading-tight font-semibold">{v}</dd>
            <dd className="truncate text-[11px] text-ink-3">{sub}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Legend({ players }: { players: PlayerSeason[] }) {
  return (
    <div className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-ink-2">
      {players.map((p, i) => (
        <span key={p.slug} className="flex items-center gap-1.5">
          <i className="inline-block h-0.5 w-4 rounded-full" style={{ background: PLAYER_COLORS[i] }} />
          {p.name}
        </span>
      ))}
    </div>
  );
}

function CompareTable({ players, keys }: { players: PlayerSeason[]; keys: MetricKey[] }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
      <table className={cn("w-full border-collapse text-sm", players.length > 2 ? "min-w-[440px] sm:min-w-[560px]" : "sm:min-w-[480px]")}>
        <caption className="sr-only">Per-90 values and percentiles for each player</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="caps pb-2 text-left text-[11.5px] font-semibold text-ink-3">
              Metric
            </th>
            {players.map((p, i) => (
              <th key={p.slug} scope="col" className="pb-2 pl-3 text-right text-xs font-medium text-ink-2 sm:pl-4">
                <span className="inline-flex max-w-[96px] items-center gap-1.5 sm:max-w-[150px]">
                  <i aria-hidden className="inline-block size-2 shrink-0 rounded-full" style={{ background: PLAYER_COLORS[i] }} />
                  <span className="truncate">{p.name}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            // Rank by percentile when everyone has one, otherwise by the raw per-90 value.
            const byPct = players.every((p) => p[`${k}_pct`] != null);
            const scores = players.map((p) => (byPct ? p[`${k}_pct`] : p[k]));
            const usable = scores.filter((v): v is number => v != null);
            const best = players.length > 1 && usable.length > 1 ? Math.max(...usable) : null;
            return (
              <tr key={k} className="border-b border-line last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-ink">
                  {METRICS[k].label}
                </th>
                {players.map((p, i) => {
                  const pct = p[`${k}_pct`];
                  const r = pct == null ? null : Math.round(pct);
                  const lead = best != null && scores[i] === best;
                  return (
                    <td key={p.slug} className="py-2 pl-3 sm:pl-4">
                      <span className="flex items-center justify-end gap-2">
                        <span className={cn("tnum", lead ? "font-semibold text-ink" : "text-ink-2")}>
                          {formatMetric(k, p[k])}
                          {lead && <span className="sr-only"> (highest)</span>}
                        </span>
                        {r != null && (
                          <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset max-sm:hidden" aria-hidden>
                            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(r, 3)}%`, background: PLAYER_COLORS[i] }} />
                          </span>
                        )}
                        <span className="tnum w-6 text-right text-xs text-ink-3">{r ?? "–"}</span>
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Suggestions() {
  return (
    <section aria-labelledby="sugg-h" className="rounded border border-line bg-surface p-4 sm:p-5">
      <h2 id="sugg-h" className="caps text-[15px] font-bold">
        Or start from a classic pairing
      </h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {SUGGESTIONS.map((s) => (
          <li key={s.label}>
            <Link
              href={compareHref(s.slugs)}
              className="group flex items-center justify-between gap-3 rounded border border-line px-3 py-2.5 transition-colors duration-150 hover:border-ink-3 hover:bg-surface-2"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{s.label}</span>
                <span className="block truncate text-xs text-ink-3">{s.note}</span>
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink" strokeWidth={1.8} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CompareSkeleton() {
  const block = "rounded bg-surface motion-safe:animate-pulse";
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading comparison">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn(block, "h-[180px]")} />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className={cn(block, "h-[520px]")} />
        <div className={cn(block, "h-[520px]")} />
      </div>
    </div>
  );
}
