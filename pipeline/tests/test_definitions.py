import gzip
from pathlib import Path

import dagster as dg
import httpx
import pyarrow as pa
import pytest

from football_pipeline import definitions as fd
from football_pipeline import raw
from football_pipeline.loaders import metrica

MT = Path(__file__).parent / "fixtures" / "metrica"


def _keys() -> set[str]:
    return {k.to_user_string() for k in fd.defs.resolve_asset_graph().get_all_asset_keys()}


def test_definitions_load() -> None:
    dg.Definitions.validate_loadable(fd.defs)


def test_asset_graph() -> None:
    keys = _keys()
    assert {"ingest/statsbomb", "ingest/skillcorner", "ingest/metrica"} <= keys
    assert {f"raw/{t}" for t in raw.SCHEMAS} <= keys
    assert {"marts/dim_player", "marts/fct_shots", "staging/stg_events"} <= keys
    assert "derived/action_values" in keys

    graph = fd.defs.resolve_asset_graph()
    parents = {
        p.to_user_string() for p in graph.get(dg.AssetKey(["raw", "freeze_frames"])).parent_keys
    }
    assert parents == {"ingest/statsbomb"}
    stg = {
        p.to_user_string() for p in graph.get(dg.AssetKey(["staging", "stg_events"])).parent_keys
    }
    assert "raw/events" in stg
    valued = graph.get(dg.AssetKey(["marts", "fct_actions_valued"])).parent_keys
    assert dg.AssetKey(["derived", "action_values"]) in valued


def test_every_dbt_test_is_an_asset_check() -> None:
    checks = fd.defs.resolve_asset_graph().asset_check_keys
    ingest = {c for c in checks if c.asset_key.path[0] == "ingest"}
    assert len(ingest) == 6
    # Singular tests that ref several models are attached to one via config meta.
    names = {c.name for c in checks}
    assert {"goals_match_score", "lineups_two_teams_eleven_starters"} <= names


def test_job_and_schedule() -> None:
    job = fd.defs.resolve_job_def("daily_refresh")
    assert job.tags["dagster/max_retries"] == "2"
    (schedule,) = fd.defs.schedules
    assert schedule.cron_schedule == "0 5 * * *"
    assert schedule.execution_timezone == "Europe/Copenhagen"


def test_schema_check_catches_drift(isolated_data_dir: Path) -> None:
    good = raw.to_table("periods", [])
    raw.write_table(good, isolated_data_dir / "raw" / "metrica" / "periods" / "match_id=1.parquet")
    assert fd.schema_problems("metrica") == []
    bad = pa.table({"provider": ["metrica"], "match_id": [1]})  # wrong columns and types
    raw.write_table(bad, isolated_data_dir / "raw" / "metrica" / "periods" / "match_id=2.parquet")
    assert fd.schema_problems("metrica") == ["periods/match_id=2.parquet"]


def test_completeness_check_catches_missing_files(isolated_data_dir: Path) -> None:
    raw.write_table(
        raw.to_table("matches", [{"provider": "skillcorner", "match_id": "9"}]),
        isolated_data_dir / "raw" / "skillcorner" / "matches" / "match_id=9.parquet",
    )
    (missing,) = fd.incomplete_matches("skillcorner")
    assert missing.startswith("9: ") and "tracking_players" in missing


def test_materialize_metrica_with_checks(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        name = request.url.path.rsplit("/", 1)[1]
        return httpx.Response(200, content=gzip.decompress((MT / f"{name}.gz").read_bytes()))

    monkeypatch.setattr(
        metrica, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    result = dg.materialize(
        [fd.ingest_metrica, *fd._ingest_checks("metrica")],
        run_config=dg.RunConfig({"ingest__metrica": fd.MetricaConfig(games=["3"], workers=1)}),
    )
    assert result.success
    (mat,) = result.asset_materializations_for_node("ingest__metrica")
    assert mat.metadata["matches_loaded"].value == 1
    assert mat.metadata["rows_events"].value == 18
    evaluations = result.get_asset_check_evaluations()
    assert len(evaluations) == 2
    assert all(e.passed for e in evaluations)
