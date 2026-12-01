from pathlib import Path

import dagster as dg
import duckdb

from football_pipeline import status


@dg.asset(key=["marts", "tiny"])
def tiny() -> int:
    return 1


@dg.asset(key=["marts", "tiny_child"], deps=[tiny])
def tiny_child() -> int:
    return 2


@dg.asset_check(asset=tiny)
def always_passes() -> dg.AssetCheckResult:
    return dg.AssetCheckResult(passed=True)


@dg.asset_check(asset=tiny)
def always_fails() -> dg.AssetCheckResult:
    return dg.AssetCheckResult(passed=False, severity=dg.AssetCheckSeverity.WARN)


tiny_job = dg.define_asset_job("daily_refresh", selection=[tiny, tiny_child])
defs = dg.Definitions(
    assets=[tiny, tiny_child], asset_checks=[always_passes, always_fails], jobs=[tiny_job]
)


def _warehouse(tmp_path: Path) -> Path:
    path = tmp_path / "warehouse.duckdb"
    con = duckdb.connect(str(path))
    con.execute(
        "create schema marts; create table marts.things as select range as id from range(5)"
    )
    con.close()
    return path


def test_sync_status_copies_runs_checks_counts_and_lineage(tmp_path: Path) -> None:
    warehouse = _warehouse(tmp_path)
    with dg.DagsterInstance.ephemeral() as instance:
        result = defs.get_job_def("daily_refresh").execute_in_process(instance=instance)
        assert result.success

        first = status.sync_status(instance, warehouse, defs, info={"schedule_cron": "0 5 * * *"})
        # A second sync replaces rows instead of adding to them.
        again = status.sync_status(instance, warehouse, defs)

    assert first.runs == again.runs == 1
    assert first.checks == 2
    assert first.tables_counted == 1
    assert again.tables_counted == 0  # counts are captured once per run

    con = duckdb.connect(str(warehouse), read_only=True)
    run = con.execute(
        "select status, trigger, assets_materialized, checks_passed, checks_failed, duration_s "
        "from ops.pipeline_runs"
    ).fetchall()
    assert len(run) == 1
    run_status, trigger, materialized, passed, failed, duration = run[0]
    assert (run_status, trigger, materialized, passed, failed) == ("success", "manual", 2, 1, 1)
    assert duration is not None and duration >= 0

    checks = dict(con.execute("select check_name, passed from ops.dq_results").fetchall())
    assert checks == {"always_passes": True, "always_fails": False}
    assert con.execute(
        "select distinct severity from ops.dq_results where not passed"
    ).fetchall() == [("warn",)]

    assert con.execute("select table_name, row_count from ops.table_row_counts").fetchall() == [
        ("things", 5)
    ]
    assert con.execute("select upstream, downstream from ops.lineage_edges").fetchall() == [
        ("marts/tiny", "marts/tiny_child")
    ]
    info = dict(con.execute("select key, value from ops.pipeline_info").fetchall())
    assert "dagster_version" in info and "synced_at" in info


def test_trigger_tag_names_who_started_the_run(tmp_path: Path) -> None:
    warehouse = _warehouse(tmp_path)
    with dg.DagsterInstance.ephemeral() as instance:
        job = defs.get_job_def("daily_refresh")
        assert job.execute_in_process(
            instance=instance, tags={"fdp/trigger": "github-actions"}
        ).success
        status.sync_status(instance, warehouse, defs)

    con = duckdb.connect(str(warehouse), read_only=True)
    assert con.execute("select trigger from ops.pipeline_runs").fetchall() == [("github-actions",)]


def test_failed_run_is_recorded_with_its_step(tmp_path: Path) -> None:
    @dg.asset(key=["marts", "broken"])
    def broken() -> None:
        raise RuntimeError("boom")

    failing = dg.Definitions(
        assets=[broken], jobs=[dg.define_asset_job("daily_refresh", selection=[broken])]
    )
    warehouse = _warehouse(tmp_path)
    with dg.DagsterInstance.ephemeral() as instance:
        result = failing.get_job_def("daily_refresh").execute_in_process(
            instance=instance, raise_on_error=False
        )
        assert not result.success
        status.sync_status(instance, warehouse, failing)

    con = duckdb.connect(str(warehouse), read_only=True)
    assert con.execute(
        "select status, steps_failed, failed_steps from ops.pipeline_runs"
    ).fetchall() == [("failure", 1, "marts__broken")]
