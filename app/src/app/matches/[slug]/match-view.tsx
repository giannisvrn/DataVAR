import Link from "next/link";
import { notFound } from "next/navigation";
import { MatchShotMap } from "@/components/charts/match-shot-map";
import { ReplayPlayer } from "@/components/charts/replay-player";
import { XgTimeline } from "@/components/charts/xg-timeline";
import { cn } from "@/lib/cn";
import {
  getMatch,
  getMatchPlayers,
  getMatchShots,
  getPhysical,
  getReplayClips,
  type MatchPlayer,
  type MatchSummary,
  type PhysicalRow,
} from "@/lib/matches";

const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const nf = new Intl.NumberFormat("en-GB");

const PROVIDER: Record<string, string> = {
  statsbomb: "StatsBomb event data",
  skillcorner: "SkillCorner broadcast tracking",
  metrica: "Metrica Sports tracking",
};

export async function MatchView({ params }: { params: PageProps<"/matches/[slug]">["params"] }) {
  const { slug } = await params;
  const m = await getMatch(slug);
  if (!m) notFound();

  const [shots, players, physical, clips] = await Promise.all([
    m.has_event_data ? getMatchShots(m.match_key) : Promise.resolve([]),
    m.has_event_data ? getMatchPlayers(m.match_key) : Promise.resolve([]),
    m.has_tracking ? getPhysical(m.match_key) : Promise.resolve([]),
    m.replay_clips ? getReplayClips(m.match_key) : Promise.resolve([]),
  ]);
  // VAEP is trained and applied on StatsBomb events only.
  const hasVaep = players.some((p) => p.vaep != null);
  const home = m.home_team ?? "Home";
  const away = m.away_team ?? "Away";

  return (
    <div className="mt-3 flex flex-col gap-4">
      <Header m={m} />

      {m.has_event_data && (
        <div className={cn("grid gap-4 xl:items-start", hasVaep && "xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]")}>
          <Card title="xG timeline" sub="Cumulative xG from our model, penalties included">
            {shots.length ? <XgTimeline shots={shots} homeTeam={home} awayTeam={away} /> : <Empty>No shots recorded.</Empty>}
          </Card>
          {hasVaep && (
            <Card title="Most valuable players" sub="VAEP in this match: what each player's actions added">
              <TopPlayers players={players} home={home} away={away} />
            </Card>
          )}
        </div>
      )}

      {m.has_event_data && shots.length > 0 && (
        <Card title="Shots" sub={`${shots.length} shots · ${shots.filter((s) => s.is_goal).length} goals`}>
          <div className="mx-auto max-w-[1000px]">
            <MatchShotMap shots={shots} homeTeam={home} awayTeam={away} pitchLength={m.pitch_length_m} pitchWidth={m.pitch_width_m} />
          </div>
        </Card>
      )}

      {clips.length > 0 && (
        <Card title="Replay" sub="Key moments: the ball entering a penalty box, from 10 seconds before to 5 after">
          <div className="mx-auto max-w-[1060px]">
            <ReplayPlayer clips={clips} homeTeam={home} awayTeam={away} pitchLength={m.pitch_length_m} pitchWidth={m.pitch_width_m} />
          </div>
        </Card>
      )}

      {physical.length > 0 && (
        <Card title="Physical" sub="From tracking, per player">
          <PhysicalTables rows={physical} home={home} away={away} provider={m.provider} />
        </Card>
      )}

      {!m.has_event_data && m.has_tracking && (
        <p className="rounded border border-line bg-surface px-4 py-3 text-sm text-ink-2">
          This match has tracking data only, so there&apos;s no shot map or xG. {m.provider === "skillcorner" ? "SkillCorner's open data has no events." : "Metrica's sample game has no event file."}
        </p>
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

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="py-8 text-center text-sm text-ink-3">{children}</p>;
}

function Header({ m }: { m: MatchSummary }) {
  const scored = m.home_score != null && m.away_score != null;
  const notes = [
    m.went_to_extra_time ? "After extra time" : null,
    m.had_penalty_shootout ? "Decided on penalties" : null,
  ].filter(Boolean);
  const meta = [
    m.match_date ? day.format(new Date(`${m.match_date}T00:00:00Z`)) : null,
    m.stadium,
    m.referee ? `Referee: ${m.referee}` : null,
  ].filter(Boolean);
  const team = (name: string | null, side: "home" | "away", xg: number | null) => (
    <div className={cn("min-w-0", side === "home" ? "text-right" : "text-left")}>
      <p className={cn("caps text-[clamp(22px,3.4vw,40px)] leading-[0.95] font-bold break-words", side === "home" ? "text-ink" : "text-ink")}>
        {name ?? (side === "home" ? "Home" : "Away")}
      </p>
      <p className={cn("mt-2 flex items-center gap-2 text-sm text-ink-3", side === "home" ? "justify-end" : "justify-start")}>
        <i aria-hidden className={cn("inline-block size-2.5 rounded-full", side === "home" ? "bg-p1" : "bg-p2")} />
        {xg != null ? <span className="tnum">xG {xg.toFixed(2)}</span> : <span>{side === "home" ? "Home" : "Away"}</span>}
      </p>
    </div>
  );

  return (
    <header className="floodlight rounded border border-line p-4 sm:p-6">
      <p className="text-center text-sm text-ink-2">
        {m.competition}
        {m.stage && m.stage !== "Regular Season" ? ` · ${m.stage}` : ""}
      </p>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 sm:gap-6">
        {team(m.home_team, "home", m.home_xg)}
        <p className="font-display tnum rounded bg-bg/60 px-3 py-1 text-[clamp(36px,6vw,64px)] leading-none font-bold sm:px-5">
          {scored ? `${m.home_score} – ${m.away_score}` : "v"}
        </p>
        {team(m.away_team, "away", m.away_xg)}
      </div>
      {notes.length > 0 && <p className="mt-3 text-center text-sm font-medium text-ink-2">{notes.join(" · ")}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-ink-3">
        {meta.map((x) => (
          <span key={x}>{x}</span>
        ))}
        <span className="flex gap-1.5">
          {m.has_event_data && <span className="caps rounded-sm border border-line px-1.5 py-0.5 text-[10.5px] font-semibold">Events</span>}
          {m.has_360 && <span className="caps rounded-sm border border-line px-1.5 py-0.5 text-[10.5px] font-semibold">360</span>}
          {m.has_tracking && <span className="caps rounded-sm bg-accent-soft px-1.5 py-0.5 text-[10.5px] font-bold text-accent-text">Tracking</span>}
        </span>
        <span>{PROVIDER[m.provider] ?? m.provider}</span>
      </div>
    </header>
  );
}

function TopPlayers({ players, home, away }: { players: MatchPlayer[]; home: string; away: string }) {
  const sides = [
    { side: "home" as const, name: home, color: "bg-p1" },
    { side: "away" as const, name: away, color: "bg-p2" },
  ];
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {sides.map(({ side, name, color }) => (
        <div key={side} className="min-w-0">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
            <i aria-hidden className={cn("inline-block size-2.5 rounded-full", color)} />
            <span className="truncate">{name}</span>
          </h3>
          <ol className="divide-y divide-line">
            {players
              .filter((p) => p.side === side)
              .slice(0, 5)
              .map((p, i) => {
                const v = p.vaep ?? 0;
                const content = (
                  <>
                    <span className="tnum w-4 text-xs text-ink-3">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug">{p.player ?? "Unknown"}</span>
                      <span className="block text-xs text-ink-3">
                        {[p.position, `${Math.round(p.minutes)} min`, p.goals ? `${p.goals} goal${p.goals > 1 ? "s" : ""}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className={cn("tnum w-12 text-right text-sm font-medium", v < 0 && "text-bad")}>{v.toFixed(2)}</span>
                  </>
                );
                return (
                  <li key={`${p.player}-${i}`}>
                    {p.player_slug ? (
                      <Link href={`/players/${p.player_slug}`} className="-mx-2 flex items-center gap-3 rounded px-2 py-2 transition-colors duration-150 hover:bg-surface-2">
                        {content}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 py-2">{content}</div>
                    )}
                  </li>
                );
              })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function PhysicalTables({ rows, home, away, provider }: { rows: PhysicalRow[]; home: string; away: string; provider: string }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 2xl:grid-cols-2">
        {(["home", "away"] as const).map((side) => (
          <div key={side} className="min-w-0">
            <h3 className="mb-2 flex items-center gap-2 text-sm font-medium">
              <i aria-hidden className={cn("inline-block size-2.5 rounded-full", side === "home" ? "bg-p1" : "bg-p2")} />
              {side === "home" ? home : away}
            </h3>
            <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
              <table className="w-full min-w-[620px] border-collapse text-sm">
                <caption className="sr-only">Physical numbers for {side === "home" ? home : away}</caption>
                <thead>
                  <tr className="border-b border-line">
                    {["#", "Player", "Tracked", "Distance", "Per 90", "High-speed", "Sprints", "Top speed"].map((h, i) => (
                      <th key={h} scope="col" className={cn("caps pb-2 text-[11px] font-semibold text-ink-3", i < 2 ? "text-left" : "pl-3 text-right")}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .filter((r) => r.side === side)
                    .map((r, i) => (
                      <tr key={`${r.player}-${i}`} className="border-b border-line last:border-0">
                        <td className="tnum w-8 py-2 text-ink-3">{r.jersey_no ?? ""}</td>
                        <th scope="row" className="max-w-[200px] truncate py-2 pr-2 text-left font-normal">
                          {r.player ?? "Unknown"}
                        </th>
                        <td className="tnum py-2 pl-3 text-right text-ink-2">{Math.round(r.minutes_tracked)}&apos;</td>
                        <td className="tnum py-2 pl-3 text-right">{(r.distance_m / 1000).toFixed(1)} km</td>
                        <td className="tnum py-2 pl-3 text-right text-ink-2">{r.distance_per90_m != null ? `${(r.distance_per90_m / 1000).toFixed(1)} km` : "–"}</td>
                        <td className="tnum py-2 pl-3 text-right text-ink-2">{nf.format(Math.round(r.hsr_distance_m))} m</td>
                        <td className="tnum py-2 pl-3 text-right text-ink-2">{r.sprints}</td>
                        <td className="tnum py-2 pl-3 text-right text-ink-2">{r.top_speed_kmh != null ? `${r.top_speed_kmh.toFixed(1)} km/h` : "–"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-ink-3">
        High-speed running is above 19.8 km/h; a sprint spends at least a second above 25.2 km/h; top speed is the fastest
        held for a full second. {provider === "skillcorner"
          ? "SkillCorner's open data is broadcast tracking: it covers the frames the camera shows (about three quarters of a match), and players off camera are estimated. Compare players per 90 tracked minutes, and treat sprint counts as approximate."
          : "Sprint counts depend on how sprints are defined and on tracking quality, so compare them within one provider."}
      </p>
    </div>
  );
}

export function MatchSkeleton() {
  const block = "rounded bg-surface motion-safe:animate-pulse";
  return (
    <div className="mt-3 flex flex-col gap-4" aria-busy="true" aria-label="Loading match">
      <div className={cn(block, "h-[190px]")} />
      <div className={cn(block, "h-[340px]")} />
    </div>
  );
}
