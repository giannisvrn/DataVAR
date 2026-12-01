import Link from "next/link";
import { Columns2 } from "lucide-react";
import { compareHref } from "@/lib/compare-params";
import { notFound } from "next/navigation";
import { Pizza } from "@/components/charts/pizza";
import { ShotMap } from "@/components/charts/shot-map";
import { VaepByMatch } from "@/components/charts/vaep-by-match";
import { ZoneMap } from "@/components/charts/zone-map";
import { cn } from "@/lib/cn";
import {
  GROUP_COLOR,
  GROUP_NAME,
  METRICS,
  TEMPLATES,
  formatMetric,
  metricLabel,
  ordinal,
  positionShort,
  type MetricKey,
} from "@/lib/metrics";
import { getMatches, getPlayerSeason, getSeasons, getShots, getSimilar, getZones, type PlayerSeason, type Zone } from "@/lib/profile";

const nf = new Intl.NumberFormat("en-GB");

const POSITION_PLURAL: Record<string, string> = {
  Goalkeeper: "goalkeepers",
  "Centre-back": "centre-backs",
  "Full-back": "full-backs",
  "Central midfield": "central midfielders",
  "Attacking midfield / winger": "attacking midfielders and wingers",
  Striker: "strikers",
};

export async function Profile({ params }: { params: PageProps<"/players/[slug]">["params"] }) {
  const { slug } = await params;
  const p = await getPlayerSeason(slug);
  if (!p) notFound();

  const [seasons, shots, matches, similar, zones] = await Promise.all([
    getSeasons(p.player_key),
    getShots(p.player_key, p.competition_season_key),
    getMatches(p.player_key, p.competition_season_key),
    getSimilar(p.player_season_key),
    getZones(p.player_season_key),
  ]);

  const template = TEMPLATES[p.position] ?? TEMPLATES["Central midfield"];
  const hasPct = p.vaep_per90_pct != null;

  return (
    <div className="mt-3 flex flex-col gap-4">
      <Header p={p} seasons={seasons} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start">
        <Card
          title="Percentiles"
          sub={
            hasPct
              ? `Per 90 against ${nf.format(p.percentile_peers ?? 0)} ${POSITION_PLURAL[p.position] ?? "players"}, ${p.percentile_pool}, 900+ minutes`
              : "Per 90"
          }
        >
          {hasPct ? (
            <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] xl:grid-cols-1 2xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
              <div className="mx-auto w-full max-w-[520px]">
                <Pizza
                  label={`Percentile pizza for ${p.name} with ${template.length} metrics`}
                  slices={template.map((k) => ({ key: k, value: p[k], pct: p[`${k}_pct`] ?? 0 }))}
                />
                <GroupLegend keys={template} />
              </div>
              <MetricTable p={p} keys={[...template, "vaep_per90"]} />
            </div>
          ) : (
            <>
              <p className="mb-4 rounded border border-line bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
                No percentiles for this season. They are calculated for the four big 2015/16 leagues only, for
                players with 900 or more minutes.
              </p>
              <MetricTable p={p} keys={[...template, "vaep_per90"]} />
            </>
          )}
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <Card title="Shots" sub="Non-penalty, our own xG model">
            <ShotStats shots={shots} />
            {shots.length ? (
              <>
                <div className="mx-auto max-w-[560px]">
                  <ShotMap shots={shots} />
                </div>
                <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-ink-3">
                  <span className="flex items-center gap-4">
                    <span className="flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full bg-accent" /> Goal
                    </span>
                    <span className="flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full border border-ink-3" /> No goal
                    </span>
                  </span>
                  <span>Circle size is xG</span>
                </div>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-ink-3">No non-penalty shots this season.</p>
            )}
          </Card>
          {matches.length > 1 && (
            <Card title="VAEP by match" sub={`${matches.length} matches, ${p.competition}`}>
              <VaepByMatch matches={matches} />
            </Card>
          )}

        </div>
      </div>

      <Card title="Passes and carries" sub="Where they start, by zone · arrows show the average progressive action from busy zones">
        <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
          <ZonePanel
            noun="passes"
            zones={zones.filter((z) => z.action_type === "pass")}
            stats={[
              ["Passes per 90", per90(p.passes, p.minutes_played)],
              ["Completed", p.passes ? `${Math.round((p.passes_completed / p.passes) * 100)}%` : "–"],
              ["Progressive per 90", per90(p.progressive_passes, p.minutes_played)],
            ]}
          />
          <ZonePanel
            noun="carries"
            zones={zones.filter((z) => z.action_type === "carry")}
            stats={[
              ["Carries per 90", per90(p.carries, p.minutes_played)],
              ["Progressive", p.carries ? `${Math.round((p.progressive_carries / p.carries) * 100)}%` : "–"],
              ["Progressive per 90", per90(p.progressive_carries, p.minutes_played)],
            ]}
          />
        </div>
        <p className="mt-4 text-xs text-ink-3">
          Attacking left to right. Shading is the share of the player&apos;s actions that start in each zone. Progressive means it moved the ball at least 10 m closer to goal, or into
          the box, from the opponent&apos;s 60% of the pitch.
        </p>
      </Card>

      <Card title="Similar players" sub="Same position, closest per-90 profile">
        {similar.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {similar.map((s) => (
              <li key={s.slug} className="relative min-w-0">
                <Link
                  href={`/players/${s.slug}`}
                  className="grid h-full grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 gap-y-2 rounded border border-line px-3 pt-3 pb-11 transition-colors duration-150 hover:border-ink-3 hover:bg-surface-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block truncate text-xs text-ink-3">{s.team ?? "Unknown team"}</span>
                    <span className="block truncate text-xs text-ink-3">{s.competition}</span>
                  </span>
                  <span className="flex items-center gap-2 self-start pt-0.5">
                    <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(0, s.similarity) * 100}%` }} />
                    </span>
                    <span className="font-display tnum text-[17px] font-semibold text-accent-text" title="Cosine similarity, 1 is identical">
                      {s.similarity.toFixed(2)}
                    </span>
                  </span>
                  <span className="col-span-2 flex flex-wrap gap-1.5" aria-label="Metrics that drive the match">
                    {s.drivers.map((d) => (
                      <span key={d.key} className="rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 text-[11.5px] text-ink-2">
                        {metricLabel(d.key)} <span className="tnum text-ink-3">{Math.round(d.share * 100)}%</span>
                      </span>
                    ))}
                  </span>
                </Link>
                <Link
                  href={compareHref([p.slug, s.slug])}
                  aria-label={`Compare ${p.name} with ${s.name}`}
                  className="caps absolute right-2 bottom-2 inline-flex h-8 items-center gap-1.5 rounded px-2 text-[12px] font-semibold text-accent-text transition-colors duration-150 hover:bg-accent-soft"
                >
                  <Columns2 aria-hidden className="size-3.5" strokeWidth={1.8} />
                  Compare
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-sm text-ink-3">
            Similar players are found for players with percentiles only.
          </p>
        )}
      </Card>

    </div>
  );
}

function per90(n: number, minutes: number) {
  return minutes ? ((n * 90) / minutes).toFixed(1) : "–";
}

function ZonePanel({ noun, zones, stats }: { noun: "passes" | "carries"; zones: Zone[]; stats: [string, string][] }) {
  return (
    <div className="min-w-0">
      <h3 className="caps mb-3 flex items-center gap-2 text-[13px] font-bold text-ink-2">
        {noun === "passes" ? "Passes" : "Carries"}
        <span aria-hidden className="h-px flex-1 bg-line" />
        <span className="font-sans text-[11.5px] font-normal tracking-normal normal-case text-ink-3">Attacking →</span>
      </h3>
      <dl className="mb-3 grid grid-cols-3 gap-3">
        {stats.map(([l, v]) => (
          <div key={l} className="min-w-0">
            <dt className="text-xs text-ink-3">{l}</dt>
            <dd className="font-display tnum text-[22px] leading-tight font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {zones.length ? (
        <ZoneMap zones={zones} noun={noun} />
      ) : (
        <p className="py-10 text-center text-sm text-ink-3">No {noun} recorded.</p>
      )}
    </div>
  );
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

function Header({ p, seasons }: { p: PlayerSeason; seasons: Awaited<ReturnType<typeof getSeasons>> }) {
  const n90 = p.minutes_played / 90;
  const kpis: { label: string; value: string; sub: string }[] = [
    { label: "Matches", value: String(p.matches_played), sub: `${p.matches_started} starts` },
    { label: "Minutes", value: nf.format(Math.round(p.minutes_played)), sub: `${(p.minutes_played / Math.max(1, p.matches_played)).toFixed(0)} per match` },
    { label: "NP goals", value: String(p.non_penalty_goals), sub: `${(p.npxg ?? 0).toFixed(1)} npxG` },
    { label: "Assists", value: String(p.assists), sub: `${(p.xa ?? 0).toFixed(1)} xA` },
    {
      label: "VAEP per 90",
      value: p.vaep_per90 == null ? "–" : p.vaep_per90.toFixed(2),
      sub: p.vaep_per90_pct == null ? `${((p.vaep_per90 ?? 0) * n90).toFixed(1)} in total` : `${ordinal(Math.round(p.vaep_per90_pct))} percentile`,
    },
  ];

  return (
    <header className="floodlight rounded border border-line">
      <div className="flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div
            className="caps grid h-[76px] w-[68px] shrink-0 place-items-center bg-accent pt-1 text-[26px] font-bold tracking-[0.02em] text-accent-ink"
            style={{ clipPath: "polygon(22% 0, 78% 0, 100% 16%, 100% 100%, 0 100%, 0 16%)", borderRadius: 4 }}
            title={p.position}
          >
            {positionShort(p.position).replace(" / ", "/")}
          </div>
          <div className="min-w-0">
            <h1 className="caps text-[clamp(34px,5vw,56px)] leading-[0.92] font-bold tracking-[0.005em] break-words">{p.name}</h1>
            <p className="mt-2 text-sm text-ink-2">
              {[p.team ?? "Unknown team", p.competition, p.position, p.country && p.country !== p.team ? p.country : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3 md:max-w-[46%] md:items-end">
          <Link
            href={compareHref([p.slug])}
            className="caps inline-flex h-10 w-fit items-center gap-2 rounded bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-[filter] duration-150 hover:brightness-110"
          >
            <Columns2 aria-hidden className="size-4" strokeWidth={1.8} />
            Compare
          </Link>
        {seasons.length > 1 && (
          <nav aria-label="Seasons" className="flex min-w-0 flex-wrap gap-1.5 md:justify-end">
            {seasons.map((s) => (
              <Link
                key={s.slug}
                href={`/players/${s.slug}`}
                aria-current={s.slug === p.slug ? "page" : undefined}
                title={`${s.team ?? "Unknown team"}, ${nf.format(Math.round(s.minutes))} minutes`}
                className="rounded border border-line px-2.5 py-1.5 text-xs text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-text"
              >
                {s.competition}
              </Link>
            ))}
          </nav>
        )}
        </div>
      </div>
      <dl className="grid grid-cols-2 border-t border-line sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="min-w-0 px-4 py-3 sm:px-5">
            <dt className="caps text-[11.5px] font-semibold text-ink-3">{k.label}</dt>
            <dd className="font-display tnum mt-0.5 text-[34px] leading-none font-semibold">{k.value}</dd>
            <dd className="mt-1 text-xs text-ink-3">{k.sub}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

function GroupLegend({ keys }: { keys: MetricKey[] }) {
  const groups = [...new Set(keys.map((k) => METRICS[k].group))].filter((g) => g !== 0) as (1 | 2 | 3 | 4)[];
  return (
    <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-ink-2">
      {groups.map((g) => (
        <span key={g} className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-[2px]" style={{ background: GROUP_COLOR[g] }} />
          {GROUP_NAME[g]}
        </span>
      ))}
    </div>
  );
}

function MetricTable({ p, keys }: { p: PlayerSeason; keys: MetricKey[] }) {
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">Per-90 values and percentiles</caption>
      <thead>
        <tr className="border-b border-line text-left">
          <th scope="col" className="caps pb-2 text-[11.5px] font-semibold text-ink-3">
            Metric
          </th>
          <th scope="col" className="caps pb-2 text-right text-[11.5px] font-semibold text-ink-3">
            Per 90
          </th>
          <th scope="col" className="caps pb-2 pl-4 text-right text-[11.5px] font-semibold text-ink-3">
            Percentile
          </th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => {
          const def = METRICS[k];
          const pct = p[`${k}_pct`];
          const r = pct == null ? null : Math.round(pct);
          return (
            <tr key={k} className="border-b border-line last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-normal text-ink">
                <span className="flex items-center gap-2">
                  <i aria-hidden className="inline-block size-2 shrink-0 rounded-[2px]" style={{ background: GROUP_COLOR[def.group] }} />
                  {def.label}
                </span>
              </th>
              <td className="tnum py-2 text-right text-ink">{formatMetric(k, p[k])}</td>
              <td className="py-2 pl-4">
                {r == null ? (
                  <span className="block text-right text-ink-3">–</span>
                ) : (
                  <span className="flex items-center justify-end gap-2">
                    <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset sm:w-20" aria-hidden>
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(r, 3)}%`, background: GROUP_COLOR[def.group] }} />
                    </span>
                    <span className={cn("tnum w-7 text-right", r >= 90 ? "font-semibold text-ink" : r <= 10 ? "text-bad" : "text-ink-2")}>{r}</span>
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ShotStats({ shots }: { shots: Awaited<ReturnType<typeof getShots>> }) {
  const goals = shots.filter((s) => s.is_goal).length;
  const xg = shots.reduce((a, s) => a + s.xg, 0);
  const stats = [
    ["Shots", String(shots.length)],
    ["Goals", String(goals)],
    ["xG", xg.toFixed(1)],
    ["xG per shot", shots.length ? (xg / shots.length).toFixed(2) : "–"],
  ];
  return (
    <dl className="mb-4 grid grid-cols-4 gap-3">
      {stats.map(([l, v]) => (
        <div key={l} className="min-w-0">
          <dt className="text-xs text-ink-3">{l}</dt>
          <dd className="font-display tnum text-[24px] leading-tight font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileSkeleton() {
  const block = "rounded bg-surface motion-safe:animate-pulse";
  return (
    <div className="mt-3 flex flex-col gap-4" aria-busy="true" aria-label="Loading player">
      <div className={cn(block, "h-[208px]")} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className={cn(block, "h-[560px]")} />
        <div className="flex flex-col gap-4">
          <div className={cn(block, "h-[420px]")} />
          <div className={cn(block, "h-[300px]")} />
        </div>
      </div>
    </div>
  );
}
