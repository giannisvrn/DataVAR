import "server-only";

import { query } from "@/lib/db";

// Reads the ops schema that `fdp status sync` (and the Dagster sensors) write
// from Dagster's run history. See pipeline/src/football_pipeline/status.py.

export type Run = {
  run_id: string;
  status: "success" | "failure" | "canceled";
  trigger: string;
  started_at: string | null;
  ended_at: string | null;
  duration_s: number | null;
  steps_succeeded: number;
  steps_failed: number;
  assets_materialized: number;
  checks_passed: number;
  checks_failed: number;
  checks_warned: number;
  failed_steps: string | null;
};

export type CheckResult = {
  asset_key: string;
  layer: string;
  check_name: string;
  passed: boolean;
  severity: string;
  status: string;
  failed_rows: number | null;
};

export type RowCount = {
  schema_name: string;
  table_name: string;
  table_type: string;
  row_count: number;
  previous: number | null;
};

export type LineageNode = { asset_key: string; layer: string; name: string; kind: string; description: string | null };
export type LineageEdge = { upstream: string; downstream: string };

const n = (v: unknown) => (v == null ? null : Number(v));

export async function hasStatus(): Promise<boolean> {
  const rows = await query<{ n: number | string }>(
    "select count(*) as n from information_schema.tables where table_schema = 'ops' and table_name = 'pipeline_runs'",
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function getRuns(limit = 30): Promise<Run[]> {
  const rows = await query<Run>(
    `
    select run_id, status, trigger,
           strftime(started_at at time zone 'UTC', '%Y-%m-%dT%H:%M:%SZ') as started_at,
           strftime(ended_at at time zone 'UTC', '%Y-%m-%dT%H:%M:%SZ') as ended_at,
           duration_s, steps_succeeded, steps_failed, assets_materialized,
           checks_passed, checks_failed, checks_warned, failed_steps
    from ops.pipeline_runs
    order by started_at desc nulls last
    limit $limit
    `,
    { limit },
  );
  return rows.map((r) => ({
    ...r,
    duration_s: n(r.duration_s),
    steps_succeeded: Number(r.steps_succeeded),
    steps_failed: Number(r.steps_failed),
    assets_materialized: Number(r.assets_materialized),
    checks_passed: Number(r.checks_passed),
    checks_failed: Number(r.checks_failed),
    checks_warned: Number(r.checks_warned),
  }));
}

export async function getChecks(runId: string): Promise<CheckResult[]> {
  const rows = await query<CheckResult>(
    `
    select asset_key, layer, check_name, passed, severity, status, failed_rows
    from ops.dq_results
    where run_id = $run
    order by passed, layer, asset_key, check_name
    `,
    { run: runId },
  );
  return rows.map((r) => ({ ...r, failed_rows: n(r.failed_rows) }));
}

/** Row counts from the newest snapshot, with the snapshot before it for comparison. */
export async function getRowCounts(): Promise<RowCount[]> {
  const rows = await query<RowCount>(`
    with snaps as (
      select run_id, dense_rank() over (order by max(captured_at) desc) as k
      from ops.table_row_counts group by run_id
    ),
    cur as (select c.* from ops.table_row_counts c join snaps s using (run_id) where s.k = 1),
    prev as (select c.* from ops.table_row_counts c join snaps s using (run_id) where s.k = 2)
    select cur.schema_name, cur.table_name, cur.table_type, cur.row_count, prev.row_count as previous
    from cur
    left join prev using (schema_name, table_name)
    order by case cur.schema_name when 'staging' then 1 when 'intermediate' then 2
                                  when 'marts' then 3 else 4 end,
             cur.table_name
  `);
  return rows.map((r) => ({ ...r, row_count: Number(r.row_count), previous: n(r.previous) }));
}

export async function getLineage(): Promise<{ nodes: LineageNode[]; edges: LineageEdge[] }> {
  const [nodes, edges] = await Promise.all([
    query<LineageNode>("select asset_key, layer, name, kind, description from ops.lineage_nodes order by asset_key"),
    query<LineageEdge>("select upstream, downstream from ops.lineage_edges"),
  ]);
  return { nodes, edges };
}

export async function getInfo(): Promise<Record<string, string>> {
  const rows = await query<{ key: string; value: string }>("select key, value from ops.pipeline_info");
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
