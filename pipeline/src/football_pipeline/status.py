"""Pipeline status for the app: copies Dagster's run history into the warehouse.

Dagster keeps runs, step results and asset check evaluations in its own
instance storage (data/dagster). The app should only read the warehouse, so
this module writes a small `ops` schema there:

- ops.pipeline_runs: one row per finished run of the daily job.
- ops.dq_results: one row per asset check evaluated in a run (every dbt test
  and the ingest contract checks).
- ops.table_row_counts: row counts of the warehouse tables, captured after
  each run so the app can show what changed.
- ops.lineage_nodes / ops.lineage_edges: the current asset graph.
- ops.pipeline_info: schedule and tool versions.

`sync_status` is idempotent: it re-reads the last N finished runs and replaces
their rows, so it can run after every run (the sensor in definitions.py) and
by hand (`fdp status sync`) without creating duplicates.
"""

from __future__ import annotations

import logging
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import dagster as dg
import duckdb
from dagster import (
    AssetCheckEvaluation,
    DagsterEventType,
    DagsterInstance,
    DagsterRunStatus,
    RunsFilter,
)

log = logging.getLogger(__name__)

FINISHED = [DagsterRunStatus.SUCCESS, DagsterRunStatus.FAILURE, DagsterRunStatus.CANCELED]
COUNTED_SCHEMAS = ("staging", "intermediate", "marts", "reference")

DDL = """
create schema if not exists ops;
create table if not exists ops.pipeline_runs (
    run_id varchar primary key,
    job_name varchar,
    status varchar,
    trigger varchar,
    parent_run_id varchar,
    started_at timestamptz,
    ended_at timestamptz,
    duration_s double,
    steps_succeeded integer,
    steps_failed integer,
    assets_materialized integer,
    checks_passed integer,
    checks_failed integer,
    checks_warned integer,
    failed_steps varchar
);
create table if not exists ops.dq_results (
    run_id varchar,
    asset_key varchar,
    layer varchar,
    check_name varchar,
    passed boolean,
    severity varchar,
    status varchar,
    failed_rows bigint,
    evaluated_at timestamptz,
    primary key (run_id, asset_key, check_name)
);
create table if not exists ops.table_row_counts (
    run_id varchar,
    captured_at timestamptz,
    schema_name varchar,
    table_name varchar,
    table_type varchar,
    row_count bigint,
    primary key (run_id, schema_name, table_name)
);
create table if not exists ops.lineage_nodes (
    asset_key varchar primary key,
    layer varchar,
    name varchar,
    kind varchar,
    description varchar
);
create table if not exists ops.lineage_edges (
    upstream varchar,
    downstream varchar,
    primary key (upstream, downstream)
);
create table if not exists ops.pipeline_info (
    key varchar primary key,
    value varchar
);
"""


def _insert(con: duckdb.DuckDBPyConnection, table: str, rows: list[tuple[Any, ...]]) -> None:
    # DuckDB's executemany rejects an empty list, and empty is normal here
    # (no checks in a run, a graph without edges).
    if rows:
        con.executemany(f"insert into {table} values ({', '.join(['?'] * len(rows[0]))})", rows)


@dataclass(frozen=True)
class SyncResult:
    runs: int
    checks: int
    tables_counted: int


def _ts(epoch: float | None) -> datetime | None:
    return datetime.fromtimestamp(epoch, tz=UTC) if epoch else None


def _trigger(tags: dict[str, str]) -> str:
    # Runs started outside Dagster's scheduler say who started them with this tag,
    # e.g. the weekly GitHub Actions workflow sets fdp/trigger=github-actions.
    if "fdp/trigger" in tags:
        return tags["fdp/trigger"]
    if "dagster/parent_run_id" in tags:
        return "retry"
    if "dagster/schedule_name" in tags:
        return "schedule"
    if "dagster/sensor_name" in tags:
        return "sensor"
    return "manual"


def _run_rows(
    instance: DagsterInstance, run: dg.DagsterRun
) -> tuple[tuple[Any, ...], list[tuple[Any, ...]]]:
    stats = instance.get_run_stats(run.run_id)
    checks: list[tuple[Any, ...]] = []
    for record in instance.all_logs(run.run_id, of_type=DagsterEventType.ASSET_CHECK_EVALUATION):
        event = record.dagster_event
        ev = event.event_specific_data if event else None
        if not isinstance(ev, AssetCheckEvaluation):
            continue
        meta = {k: getattr(v, "value", v) for k, v in ev.metadata.items()}
        key = ev.asset_key.to_user_string()
        # dbt reports pass / warn / fail / error; other checks only passed or not.
        status = str(meta.get("status") or ("pass" if ev.passed else "fail"))
        failed = meta.get("dagster_dbt/failed_row_count")
        checks.append(
            (
                run.run_id,
                key,
                ev.asset_key.path[0],
                ev.check_name,
                bool(ev.passed),
                ev.severity.value.lower(),
                status,
                int(failed) if isinstance(failed, int | float) else None,
                _ts(record.timestamp),
            )
        )

    failed_steps = sorted(
        {
            r.step_key
            for r in instance.all_logs(run.run_id, of_type=DagsterEventType.STEP_FAILURE)
            if r.step_key
        }
    )
    statuses = Counter(c[6] for c in checks)
    run_row = (
        run.run_id,
        run.job_name,
        run.status.value.lower(),
        _trigger(dict(run.tags)),
        run.tags.get("dagster/parent_run_id"),
        _ts(stats.start_time),
        _ts(stats.end_time),
        (stats.end_time - stats.start_time) if stats.start_time and stats.end_time else None,
        stats.steps_succeeded,
        stats.steps_failed,
        stats.materializations,
        statuses["pass"],
        statuses["fail"] + statuses["error"],
        statuses["warn"],
        ", ".join(failed_steps) or None,
    )
    return run_row, checks


def _lineage(defs: dg.Definitions) -> tuple[list[tuple[Any, ...]], list[tuple[str, str]]]:
    graph = defs.resolve_asset_graph()
    nodes: list[tuple[Any, ...]] = []
    edges: list[tuple[str, str]] = []
    for key in graph.get_all_asset_keys():
        node = graph.get(key)
        path = key.path
        kind = (
            "source"
            if path[0] == "ingest"
            else "raw"
            if path[0] == "raw"
            else "python"
            if path[0] == "derived" or not node.is_materializable
            else "dbt"
        )
        nodes.append((key.to_user_string(), path[0], path[-1], kind, node.description))
        edges += [(p.to_user_string(), key.to_user_string()) for p in node.parent_keys]
    return nodes, edges


def _row_counts(con: duckdb.DuckDBPyConnection, run_id: str) -> list[tuple[Any, ...]]:
    tables = con.execute(
        """
        select table_schema, table_name, table_type
        from information_schema.tables
        where table_schema in ? order by 1, 2
        """,
        [list(COUNTED_SCHEMAS)],
    ).fetchall()
    now = datetime.now(tz=UTC)
    rows = []
    for schema, name, kind in tables:
        (n,) = con.execute(f'select count(*) from "{schema}"."{name}"').fetchone() or (0,)
        rows.append((run_id, now, schema, name, "view" if kind == "VIEW" else "table", n))
    return rows


def sync_status(
    instance: DagsterInstance,
    warehouse: Path,
    defs: dg.Definitions,
    *,
    job_name: str = "daily_refresh",
    limit: int = 60,
    info: dict[str, str] | None = None,
) -> SyncResult:
    """Copy the last `limit` finished runs of `job_name` into the warehouse's ops schema."""
    runs = instance.get_runs(filters=RunsFilter(job_name=job_name, statuses=FINISHED), limit=limit)
    run_rows: list[tuple[Any, ...]] = []
    check_rows: list[tuple[Any, ...]] = []
    for run in runs:
        r, c = _run_rows(instance, run)
        run_rows.append(r)
        check_rows += c
    nodes, edges = _lineage(defs)

    con = duckdb.connect(str(warehouse))
    try:
        con.execute(DDL)
        con.execute("begin")
        ids = [r[0] for r in run_rows]
        if ids:
            con.execute("delete from ops.pipeline_runs where run_id in ?", [ids])
            con.execute("delete from ops.dq_results where run_id in ?", [ids])
            _insert(con, "ops.pipeline_runs", run_rows)
            _insert(con, "ops.dq_results", check_rows)

        # Row counts describe the warehouse as it is now, so they belong to the
        # newest run and are captured once per run.
        counted = 0
        if run_rows:
            latest = max(run_rows, key=lambda r: r[6] or datetime.min.replace(tzinfo=UTC))[0]
            seen = con.execute(
                "select count(*) from ops.table_row_counts where run_id = ?", [latest]
            ).fetchone()
            if not seen or seen[0] == 0:
                counts = _row_counts(con, latest)
                _insert(con, "ops.table_row_counts", counts)
                counted = len(counts)

        con.execute("delete from ops.lineage_edges")
        con.execute("delete from ops.lineage_nodes")
        _insert(con, "ops.lineage_nodes", nodes)
        _insert(con, "ops.lineage_edges", edges)

        con.execute("delete from ops.pipeline_info")
        meta = {
            "synced_at": datetime.now(tz=UTC).isoformat(),
            "dagster_version": dg.__version__,
            "duckdb_version": duckdb.__version__,
            **(info or {}),
        }
        _insert(con, "ops.pipeline_info", list(meta.items()))
        con.execute("commit")
    except Exception:
        con.execute("rollback")
        raise
    finally:
        con.close()

    log.info("Synced %d runs, %d checks, %d table counts", len(run_rows), len(check_rows), counted)
    return SyncResult(runs=len(run_rows), checks=len(check_rows), tables_counted=counted)
