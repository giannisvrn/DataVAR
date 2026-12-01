import { CircleAlert, CircleCheck, CircleX, Clock3 } from "lucide-react";
import { connection } from "next/server";
import { LineageGraph } from "@/components/charts/lineage-graph";
import { cn } from "@/lib/cn";
import { layoutLineage } from "@/lib/lineage-layout";
import { getChecks, getInfo, getLineage, getRowCounts, getRuns, hasStatus, type CheckResult, type Run } from "@/lib/pipeline";

const TZ = "Europe/Copenhagen";
const nf = new Intl.NumberFormat("en-GB");
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const when = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const whenLong = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const rel = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });

const LAYER_LABEL: Record<string, string> = {
  ingest: "Loaders",
  staging: "Staging",
  intermediate: "Intermediate",
  marts: "Marts",
  dbt: "Reference seeds",
  derived: "Python assets",
};

const TRIGGER_LABEL: Record<string, string> = {
  schedule: "scheduled",
  "github-actions": "GitHub Actions",
  sensor: "sensor",
  retry: "retry",
  manual: "manual",
};
const triggerLabel = (t: string) => TRIGGER_LABEL[t] ?? t;

function duration(s: number | null) {
  if (s == null) return "–";
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s - m * 60);
  return rest ? `${m} min ${rest} s` : `${m} min`;
}

function ago(iso: string | null, now: number) {
  if (!iso) return "";
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (Math.abs(mins) < 60) return rel.format(mins, "minute");
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 48) return rel.format(hours, "hour");
  return rel.format(Math.round(hours / 24), "day");
}

/** "0 5 * * *" in a time zone: the wall-clock time and minutes until the next run. */
function nextDaily(cron: string | undefined, tz: string, now: Date): { label: string; inMinutes: number } | null {
  const m = cron && /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (!m) return null;
  const [min, hour] = [Number(m[1]), Number(m[2])];
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const nowMin = Number(parts.hour) * 60 + Number(parts.minute);
  const target = hour * 60 + min;
  return {
    label: `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`,
    inMinutes: (target - nowMin + 1440) % 1440 || 1440,
  };
}

export async function PipelineView() {
  // Request time, never build time: the status changes after every run, and
  // "time ago" and "next run" depend on the current time.
  await connection();
  if (!(await hasStatus())) return <NoHistory />;
  const now = new Date();

  const [runs, rowCounts, lineage, info] = await Promise.all([getRuns(), getRowCounts(), getLineage(), getInfo()]);
  if (!runs.length) return <NoHistory />;
  const last = runs[0];
  const checks = await getChecks(last.run_id);
  const next = nextDaily(info.schedule_cron, info.schedule_timezone ?? TZ, now);
  const martRows = rowCounts.filter((r) => r.schema_name === "marts").reduce((a, r) => a + r.row_count, 0);
  const totalChecks = last.checks_passed + last.checks_failed + last.checks_warned;
  const layout = layoutLineage(lineage.nodes, lineage.edges);

  return (
    <div className="flex flex-col gap-4">
      <LastRun last={last} now={now.getTime()} next={next} />

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded border border-line bg-line sm:grid-cols-5">
        {[
          ["Checks passed", `${last.checks_passed} / ${totalChecks}`, last.checks_failed ? `${last.checks_failed} failed` : last.checks_warned ? `${last.checks_warned} warnings` : "in the last run"],
          ["Assets built", String(last.assets_materialized), `${last.steps_succeeded} steps`],
          ["Rows in marts", compact.format(martRows), `${rowCounts.filter((r) => r.schema_name === "marts").length} tables`],
          ["Assets in the graph", String(lineage.nodes.length), `${lineage.edges.length} dependencies`],
          ["Runs recorded", String(runs.length), `${runs.filter((r) => r.status === "success").length} succeeded`],
        ].map(([l, v, sub]) => (
          <div key={l} className="min-w-0 bg-surface px-4 py-3 last:max-sm:col-span-2 sm:px-5">
            <dt className="caps text-[11.5px] font-semibold text-ink-3">{l}</dt>
            <dd className="font-display tnum mt-0.5 text-[clamp(24px,2.6vw,30px)] leading-none font-semibold">{v}</dd>
            <dd className="mt-1 text-xs text-ink-3">{sub}</dd>
          </div>
        ))}
      </dl>

      <Card title="Lineage" sub="From provider to mart, as Dagster sees it">
        <LineageGraph layout={layout} />
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:items-start">
        <Card title="Data quality" sub={`${totalChecks} checks in the last run: dbt tests and load contracts`}>
          <Quality checks={checks} />
        </Card>
        <Card title="Runs" sub={`Daily job "${info.job_name ?? "daily_refresh"}"`}>
          <RunTable runs={runs} now={now.getTime()} />
        </Card>
      </div>

      <Card title="Tables" sub={`Row counts after the last run${rowCounts.some((r) => r.previous != null) ? ", change since the run before" : ""}`}>
        <RowCounts rows={rowCounts} />
      </Card>

      <p className="text-xs text-ink-3">
        Dagster {info.dagster_version} · DuckDB {info.duckdb_version} · status synced {info.synced_at ? whenLong.format(new Date(info.synced_at)) : "–"} (Copenhagen time)
      </p>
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

function StatusPill({ status }: { status: Run["status"] }) {
  const s =
    status === "success"
      ? { Icon: CircleCheck, text: "Succeeded", cls: "bg-good/15 text-good" }
      : status === "failure"
        ? { Icon: CircleX, text: "Failed", cls: "bg-bad/15 text-bad" }
        : { Icon: CircleAlert, text: "Cancelled", cls: "bg-surface-2 text-ink-2" };
  return (
    <span className={cn("caps inline-flex h-6 items-center gap-1.5 rounded-sm px-2 text-[12px] font-bold", s.cls)}>
      <s.Icon aria-hidden className="size-3.5" strokeWidth={2.2} />
      {s.text}
    </span>
  );
}

function headline(r: Run) {
  const total = r.checks_passed + r.checks_failed + r.checks_warned;
  if (r.status === "failure") return r.steps_failed ? `${r.steps_failed} step${r.steps_failed > 1 ? "s" : ""} failed` : "Run failed";
  if (r.status === "canceled") return "Run cancelled";
  if (r.checks_failed) return `${r.checks_failed} of ${total} checks failed`;
  return total ? `All ${total} checks passed` : "Run succeeded";
}

function LastRun({ last, now, next }: { last: Run; now: number; next: { label: string; inMinutes: number } | null }) {
  const ok = last.status === "success";
  return (
    <section
      aria-labelledby="last-run-h"
      className="floodlight relative overflow-hidden rounded border border-line"
      style={{ boxShadow: `inset 3px 0 0 ${ok ? "var(--good)" : "var(--bad)"}` }}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="last-run-h" className="caps text-[15px] font-bold text-ink-2">
              Last run
            </h2>
            <StatusPill status={last.status} />
          </div>
          <p className="caps mt-2 text-[clamp(28px,4vw,44px)] leading-none font-bold">{headline(last)}</p>
          <p className="mt-2 text-sm text-ink-2">
            {last.started_at ? (
              <>
                Started <time dateTime={last.started_at}>{whenLong.format(new Date(last.started_at))}</time> ({ago(last.started_at, now)}) ·
                ran for {duration(last.duration_s)} · {triggerLabel(last.trigger)}
              </>
            ) : (
              "Start time not recorded"
            )}
          </p>
          {last.failed_steps && <p className="mt-1 text-sm text-bad">Failed steps: {last.failed_steps}</p>}
        </div>
        {next && (
          <div className="flex shrink-0 items-center gap-3 rounded border border-line bg-surface/60 px-4 py-3">
            <Clock3 aria-hidden className="size-5 text-accent" strokeWidth={1.8} />
            <div>
              <p className="caps text-[11.5px] font-semibold text-ink-3">Next scheduled run</p>
              <p className="text-sm">
                Daily at <span className="font-semibold">{next.label}</span> Copenhagen time, in{" "}
                <span className="tnum">
                  {next.inMinutes >= 60 ? `${Math.floor(next.inMinutes / 60)} h ${next.inMinutes % 60} min` : `${next.inMinutes} min`}
                </span>
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Quality({ checks }: { checks: CheckResult[] }) {
  const layers = [...new Set(checks.map((c) => c.layer))].sort(
    (a, b) => Object.keys(LAYER_LABEL).indexOf(a) - Object.keys(LAYER_LABEL).indexOf(b),
  );
  const failing = checks.filter((c) => !c.passed);
  return (
    <div className="flex flex-col gap-4">
      <ul className="grid gap-2 sm:grid-cols-2">
        {layers.map((layer) => {
          const cs = checks.filter((c) => c.layer === layer);
          const passed = cs.filter((c) => c.passed).length;
          const pct = (passed / cs.length) * 100;
          return (
            <li key={layer} className="rounded border border-line px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{LAYER_LABEL[layer] ?? layer}</span>
                <span className="tnum text-xs text-ink-3">
                  {passed} / {cs.length}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
                <div className={cn("h-full rounded-full", pct === 100 ? "bg-good" : "bg-bad")} style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      {failing.length ? (
        <div>
          <h3 className="caps mb-2 text-[13px] font-bold text-bad">Failing checks</h3>
          <CheckList checks={failing} />
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded border border-good/30 bg-good/10 px-3 py-2.5 text-sm text-ink">
          <CircleCheck aria-hidden className="size-4 shrink-0 text-good" strokeWidth={2} />
          Every check passed in the last run.
        </p>
      )}

      <details className="group rounded border border-line">
        <summary className="caps flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[13px] font-semibold text-ink-2 hover:text-ink">
          All {checks.length} checks
          <span aria-hidden className="text-ink-3 transition-transform duration-150 group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="max-h-[420px] overflow-y-auto border-t border-line px-3 py-1">
          <CheckList checks={checks} />
        </div>
      </details>
    </div>
  );
}

function CheckList({ checks }: { checks: CheckResult[] }) {
  return (
    <ul className="divide-y divide-line">
      {checks.map((c) => (
        <li key={`${c.asset_key}/${c.check_name}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 py-2">
          {c.passed ? (
            <CircleCheck aria-label="Passed" className="mt-0.5 size-4 text-good" strokeWidth={2} />
          ) : (
            <CircleX aria-label="Failed" className="mt-0.5 size-4 text-bad" strokeWidth={2} />
          )}
          <span className="min-w-0">
            <span className="block truncate font-mono text-[12.5px] text-ink" title={c.check_name}>
              {c.check_name}
            </span>
            <span className="block truncate text-xs text-ink-3">{c.asset_key}</span>
          </span>
          <span className="tnum text-right text-xs text-ink-3">
            {c.failed_rows ? `${nf.format(c.failed_rows)} rows` : c.severity === "warn" ? "warning" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function RunTable({ runs, now }: { runs: Run[]; now: number }) {
  const longest = Math.max(1, ...runs.map((r) => r.duration_s ?? 0));
  return (
    <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
      <table className="w-full min-w-[480px] border-collapse text-sm">
        <caption className="sr-only">Recent pipeline runs</caption>
        <thead>
          <tr className="border-b border-line text-left">
            {["Status", "Started", "Duration", "Assets", "Checks"].map((h, i) => (
              <th key={h} scope="col" className={cn("caps pb-2 text-[11.5px] font-semibold text-ink-3", i > 1 && "pl-3 text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.run_id} className="border-b border-line last:border-0">
              <td className="py-2.5 pr-3">
                <StatusPill status={r.status} />
              </td>
              <td className="py-2.5 pr-3">
                <span className="block whitespace-nowrap">{r.started_at ? when.format(new Date(r.started_at)) : "–"}</span>
                <span className="block text-xs text-ink-3">
                  {ago(r.started_at, now)} · {triggerLabel(r.trigger)} · <span className="font-mono">{r.run_id.slice(0, 8)}</span>
                </span>
              </td>
              <td className="py-2.5 pl-3 text-right">
                <span className="flex items-center justify-end gap-2">
                  <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line ring-inset" aria-hidden>
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${((r.duration_s ?? 0) / longest) * 100}%` }} />
                  </span>
                  <span className="tnum w-[72px] text-right whitespace-nowrap">{duration(r.duration_s)}</span>
                </span>
              </td>
              <td className="tnum py-2.5 pl-3 text-right">{r.assets_materialized}</td>
              <td className="tnum py-2.5 pl-3 text-right whitespace-nowrap">
                <span className={r.checks_failed ? "font-semibold text-bad" : "text-ink"}>
                  {r.checks_passed}/{r.checks_passed + r.checks_failed + r.checks_warned}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowCounts({ rows }: { rows: Awaited<ReturnType<typeof getRowCounts>> }) {
  const schemas = [...new Set(rows.map((r) => r.schema_name))];
  const max = Math.max(1, ...rows.map((r) => r.row_count));
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
      {schemas.map((schema) => (
        <div key={schema} className="min-w-0">
          <h3 className="caps mb-2 text-[13px] font-bold text-ink-2">{schema}</h3>
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Row counts in the {schema} schema</caption>
            <tbody>
              {rows
                .filter((r) => r.schema_name === schema)
                .map((r) => {
                  const delta = r.previous == null ? null : r.row_count - r.previous;
                  return (
                    <tr key={r.table_name} className="border-b border-line last:border-0">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        <span className="block truncate font-mono text-[12.5px]" title={r.table_name}>
                          {r.table_name}
                        </span>
                      </th>
                      <td className="w-[38%] py-1.5 max-sm:hidden">
                        {/* log scale, so 35-row seeds and 30-million-row event tables share one axis */}
                        <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                          <span
                            className="block h-full rounded-full bg-accent/70"
                            style={{ width: `${Math.max(2, (Math.log10(r.row_count + 1) / Math.log10(max + 1)) * 100)}%` }}
                          />
                        </span>
                      </td>
                      <td className="tnum py-1.5 pl-3 text-right whitespace-nowrap">{nf.format(r.row_count)}</td>
                      <td className={cn("tnum w-16 py-1.5 pl-2 text-right text-xs whitespace-nowrap", delta ? (delta > 0 ? "text-good" : "text-bad") : "text-ink-3")}>
                        {delta == null ? "" : delta === 0 ? "±0" : `${delta > 0 ? "+" : "−"}${compact.format(Math.abs(delta))}`}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function NoHistory() {
  return (
    <div className="max-w-[64ch] rounded border border-line bg-surface p-6">
      <h2 className="caps text-2xl font-bold">No run history yet</h2>
      <p className="mt-2 text-ink-2">
        This page reads the run history that Dagster records after each run of the daily job, copied to the
        app&apos;s database. To create it, run the job, copy its history into the warehouse, and publish:
      </p>
      <pre className="mt-4 overflow-x-auto rounded bg-surface-2 p-3 font-mono text-[13px] text-ink">
        {"uv run fdp dagster job execute -m football_pipeline.definitions -j daily_refresh\nuv run fdp status sync\nuv run fdp publish"}
      </pre>
    </div>
  );
}

export function PipelineSkeleton() {
  const block = "rounded bg-surface motion-safe:animate-pulse";
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading pipeline status">
      <div className={cn(block, "h-[150px]")} />
      <div className={cn(block, "h-[96px]")} />
      <div className={cn(block, "h-[420px]")} />
    </div>
  );
}
