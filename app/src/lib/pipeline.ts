import "server-only";

import { db } from "@/lib/db";

// Reads the pipeline tables that `fdp status sync` builds from Dagster's run
// history and `fdp publish` copies to Postgres. See pipeline/src/football_pipeline/status.py.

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

const ISO = "YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"";

export async function hasStatus(): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`select to_regclass('app.pipeline_runs') is not null as ok`;
  return row?.ok ?? false;
}

export async function getRuns(limit = 30): Promise<Run[]> {
  return db()<Run[]>`
    select run_id, status, trigger,
           to_char(started_at at time zone 'UTC', ${ISO}) as started_at,
           to_char(ended_at at time zone 'UTC', ${ISO}) as ended_at,
           duration_s, steps_succeeded, steps_failed, assets_materialized,
           checks_passed, checks_failed, checks_warned, failed_steps
    from app.pipeline_runs
    order by started_at desc nulls last
    limit ${limit}
  `;
}

export async function getChecks(runId: string): Promise<CheckResult[]> {
  return db()<CheckResult[]>`
    select asset_key, layer, check_name, passed, severity, status, failed_rows
    from app.dq_results
    where run_id = ${runId}
    order by passed, layer, asset_key, check_name
  `;
}

/** Row counts from the newest snapshot, with the snapshot before it for comparison. */
export async function getRowCounts(): Promise<RowCount[]> {
  return db()<RowCount[]>`
    with snaps as (
      select run_id, dense_rank() over (order by max(captured_at) desc) as k
      from app.table_row_counts group by run_id
    ),
    cur as (select c.* from app.table_row_counts c join snaps s using (run_id) where s.k = 1),
    prev as (select c.* from app.table_row_counts c join snaps s using (run_id) where s.k = 2)
    select cur.schema_name, cur.table_name, cur.table_type, cur.row_count, prev.row_count as previous
    from cur
    left join prev using (schema_name, table_name)
    order by case cur.schema_name when 'staging' then 1 when 'intermediate' then 2
                                  when 'marts' then 3 else 4 end,
             cur.table_name
  `;
}

export async function getLineage(): Promise<{ nodes: LineageNode[]; edges: LineageEdge[] }> {
  const sql = db();
  const [nodes, edges] = await Promise.all([
    sql<LineageNode[]>`select asset_key, layer, name, kind, description from app.lineage_nodes order by asset_key`,
    sql<LineageEdge[]>`select upstream, downstream from app.lineage_edges`,
  ]);
  return { nodes, edges };
}

export async function getInfo(): Promise<Record<string, string>> {
  const rows = await db()<{ key: string; value: string }[]>`select key, value from app.pipeline_info`;
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}
