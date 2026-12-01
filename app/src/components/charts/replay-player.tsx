"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReplayClip } from "@/lib/matches";
import { PitchLines } from "./zone-map";

// Drawn at 105 x 68; tracking is in metres on the real pitch with y pointing up
// and the home team attacking right, so x is scaled and y flipped for the screen.
const L = 105;
const W = 68;
const SPEEDS = [0.5, 1, 2] as const;

type XY = [number, number] | null;

function at(track: XY[], t: number): [number, number] | null {
  const i = Math.floor(t);
  const f = t - i;
  const a = track[i];
  const b = track[Math.min(i + 1, track.length - 1)];
  if (a && b) return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  return a ?? b ?? null;
}

/** mm:ss on the match clock: the second half starts at 45:00, extra time at 90:00 and 105:00. */
export function matchClock(period: number, seconds: number): string {
  const base = [0, 0, 45, 90, 105][period] ?? 0;
  const total = Math.max(0, Math.floor(base * 60 + seconds));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function ReplayPlayer({
  clips,
  homeTeam,
  awayTeam,
  pitchLength,
  pitchWidth,
}: {
  clips: ReplayClip[];
  homeTeam: string;
  awayTeam: string;
  pitchLength: number;
  pitchWidth: number;
}) {
  const [clipIndex, setClipIndex] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const raf = useRef<number | null>(null);
  // The loop reads and writes the position here; state only drives rendering.
  const pos = useRef(0);
  const seek = (v: number) => {
    pos.current = v;
    setT(v);
  };

  const clip = clips[clipIndex];
  const last = clip.samples - 1;
  const entrySample = (clip.entry_s - clip.start_s) * clip.hz;

  useEffect(() => {
    if (!playing) return;
    let prev: number | null = null;
    const tick = (now: number) => {
      const dt = prev == null ? 0 : now - prev;
      prev = now;
      const next = Math.min(last, pos.current + (dt / 1000) * clip.hz * speed);
      pos.current = next;
      setT(next);
      if (next >= last) setPlaying(false);
      else raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, [playing, speed, clip.hz, last]);

  const toScreen = (p: [number, number]) => {
    const x = Math.min(L + 3, Math.max(-3, (p[0] * L) / pitchLength));
    const y = Math.min(W + 3, Math.max(-3, (p[1] * W) / pitchWidth));
    return [x, W - y] as const;
  };

  const choose = (i: number) => {
    setClipIndex(i);
    seek(0);
    setPlaying(true);
  };

  const togglePlay = () => {
    if (pos.current >= last) seek(0);
    setPlaying((p) => !p);
  };

  const ball = at(clip.ball, t);
  const trail = Array.from({ length: 6 }, (_, k) => clip.ball[Math.floor(t) - k]).filter((b): b is [number, number] => !!b);
  const team = { home: homeTeam, away: awayTeam };
  const clock = matchClock(clip.period, clip.start_s + t / clip.hz);

  return (
    <div
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (e.key === " " && target.tagName !== "BUTTON" && target.tagName !== "INPUT") {
          e.preventDefault();
          togglePlay();
        } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && target.tagName !== "INPUT") {
          e.preventDefault();
          setPlaying(false);
          seek(Math.min(last, Math.max(0, Math.round(pos.current) + (e.key === "ArrowRight" ? 1 : -1))));
        }
      }}
    >
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Key moments">
        {clips.map((c, i) => (
          <button
            key={c.clip_no}
            type="button"
            aria-pressed={i === clipIndex}
            onClick={() => choose(i)}
            className="h-9 cursor-pointer rounded border border-line px-2.5 text-left text-[12.5px] text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-ink"
          >
            <span className="tnum font-medium">{matchClock(c.period, c.entry_s).slice(0, 5)}</span>{" "}
            <span className="text-ink-3">{team[c.attacking]} attack</span>
          </button>
        ))}
      </div>

      <div className="relative">
        <svg
          viewBox={`-4 -4 ${L + 8} ${W + 8}`}
          className="block h-auto w-full rounded"
          role="img"
          aria-label={`Replay at ${clock}: ${team[clip.attacking]} attack into the box. ${homeTeam} attack right, ${awayTeam} attack left.`}
        >
          <rect x={-4} y={-4} width={L + 8} height={W + 8} fill="var(--pitch)" />
          {Array.from({ length: 5 }, (_, i) => (
            <rect key={i} x={i * 21} y={0} width={10.5} height={W} fill="var(--pitch-2)" />
          ))}
          <PitchLines />

          {clip.players.map((p) => {
            const here = at(p.xy, t);
            if (!here) return null;
            const [x, y] = toScreen(here);
            return (
              <g key={p.key} transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
                <title>{`${p.name ?? "Unknown"}${p.no != null ? ` (${p.no})` : ""}, ${team[p.side]}`}</title>
                <circle r={1.35} fill={p.side === "home" ? "var(--p1)" : "var(--p2)"} stroke="var(--pitch)" strokeWidth={0.25} />
                {p.no != null && (
                  <text textAnchor="middle" dominantBaseline="central" className="font-display text-[1.25px] font-bold" fill="var(--bg)">
                    {p.no}
                  </text>
                )}
              </g>
            );
          })}

          {trail.length > 1 && (
            <polyline
              points={trail.map((b) => toScreen(b).join(",")).join(" ")}
              fill="none"
              stroke="var(--ink)"
              strokeOpacity={0.35}
              strokeWidth={0.35}
              strokeLinecap="round"
            />
          )}
          {ball &&
            (() => {
              const [x, y] = toScreen(ball);
              return <circle cx={x} cy={y} r={0.65} fill="var(--ink)" stroke="var(--pitch)" strokeWidth={0.2} />;
            })()}
        </svg>
        <span className="font-display tnum pointer-events-none absolute top-2 right-3 rounded bg-bg/70 px-2 py-0.5 text-[15px] font-semibold">
          {clock}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Pause" : t >= last ? "Replay" : "Play"}
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded bg-accent text-accent-ink transition-[filter] duration-150 hover:brightness-110"
        >
          {playing ? (
            <Pause aria-hidden className="size-5" strokeWidth={2} />
          ) : t >= last ? (
            <RotateCcw aria-hidden className="size-5" strokeWidth={2} />
          ) : (
            <Play aria-hidden className="ml-0.5 size-5" strokeWidth={2} />
          )}
        </button>

        <div className="relative min-w-[180px] flex-1">
          <input
            type="range"
            min={0}
            max={last}
            step={0.01}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              seek(Number(e.target.value));
            }}
            aria-label="Position in the clip"
            aria-valuetext={clock}
            className="h-2 w-full cursor-pointer accent-[var(--accent)]"
          />
          {/* where the ball enters the box */}
          <span
            aria-hidden
            className="pointer-events-none absolute -top-1 h-4 w-0.5 rounded-full bg-ink-2"
            style={{ left: `calc(${(entrySample / last) * 100}% - 1px)` }}
            title="Ball enters the box"
          />
        </div>

        <div className="flex rounded border border-line p-0.5" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
              className="tnum h-8 min-w-10 cursor-pointer rounded-sm px-2 text-[13px] text-ink-2 aria-pressed:bg-surface-2 aria-pressed:font-medium aria-pressed:text-ink"
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-3">
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-full bg-p1" /> {homeTeam}, attacking right
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-full bg-p2" /> {awayTeam}, attacking left
        </span>
        <span className="hidden sm:inline">Space plays and pauses · arrow keys step a frame</span>
      </div>
    </div>
  );
}
