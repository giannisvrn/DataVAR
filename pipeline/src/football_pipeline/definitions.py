"""Dagster definitions: provider loaders → raw Parquet → dbt, run daily.

Start the UI with ``uv run fdp dagster dev``.

Asset graph:
- ingest/statsbomb, ingest/skillcorner, ingest/metrica: the loaders. Each
  writes several raw tables and has two blocking checks (files match the raw
  contract, every listed match is fully written), so dbt never runs on a
  broken load.
- raw/<table>: the raw Parquet tables dbt reads as sources. They are written by
  the ingest assets, so they have no compute of their own; they exist to show
  lineage from provider to model.
- staging/*, intermediate/*, marts/*: dbt models. Every dbt test becomes an
  asset check.
"""

import os
from collections.abc import Iterator, Mapping
from typing import Any

import dagster as dg
import duckdb
import pyarrow.parquet as pq
from dagster_dbt import (
    DagsterDbtTranslator,
    DagsterDbtTranslatorSettings,
    DbtCliResource,
    DbtProject,
    dbt_assets,
)
from pydantic import Field

from football_pipeline import publish, raw, status, valuation
from football_pipeline.loaders import metrica, skillcorner, statsbomb
from football_pipeline.loaders._common import LoadResult, match_file
from football_pipeline.paths import DBT_DIR, data_dir, raw_dir

# dbt's profile reads the warehouse location from FDP_DATA_DIR.
os.environ.setdefault("FDP_DATA_DIR", str(data_dir().resolve()))

INGEST_RETRY = dg.RetryPolicy(
    max_retries=3, delay=60, backoff=dg.Backoff.EXPONENTIAL, jitter=dg.Jitter.PLUS_MINUS
)
DBT_RETRY = dg.RetryPolicy(max_retries=1, delay=30)

# Which raw tables each provider writes, and the table whose file marks a match as complete.
PROVIDER_TABLES: dict[str, tuple[str, ...]] = {
    "statsbomb": (
        "competitions",
        "matches",
        "periods",
        "lineups",
        "player_positions",
        "events",
        "freeze_frames",
    ),
    "skillcorner": (
        "competitions",
        "matches",
        "periods",
        "lineups",
        "player_positions",
        "tracking_frames",
        "tracking_players",
    ),
    "metrica": (
        "competitions",
        "matches",
        "periods",
        "lineups",
        "player_positions",
        "events",
        "tracking_frames",
        "tracking_players",
    ),
}
DONE_MARKERS = {
    "statsbomb": statsbomb.DONE_MARKER,
    "skillcorner": skillcorner.DONE_MARKER,
    "metrica": metrica.DONE_MARKER,
}
CREDITS = {
    "statsbomb": "Data: StatsBomb open data (github.com/hudl/open-data).",
    "skillcorner": "Data: SkillCorner open data (github.com/SkillCorner/opendata), MIT.",
    "metrica": "Data: Metrica Sports sample data (github.com/metrica-sports/sample-data).",
}


# --------------------------------------------------------------------------- #
# Ingest assets
# --------------------------------------------------------------------------- #


class StatsBombConfig(dg.Config):
    seasons: list[str] = Field(
        default=[f"{c}:{s}" for c, s in statsbomb.DEFAULT_SELECTION],
        description="COMPETITION_ID:SEASON_ID pairs. Defaults to the curated set.",
    )
    all_seasons: bool = False
    force: bool = False
    workers: int = 4


class SkillCornerConfig(dg.Config):
    matches: list[str] | None = None
    force: bool = False
    workers: int = 2


class MetricaConfig(dg.Config):
    games: list[str] | None = None
    force: bool = False
    workers: int = 2


def _materialize(result: LoadResult) -> dg.MaterializeResult:
    metadata: dict[str, Any] = {
        "matches_loaded": result.matches_loaded,
        "matches_already_current": result.matches_skipped,
        "matches_failed": len(result.failures),
        "credit": CREDITS[result.provider],
        **{f"rows_{table}": n for table, n in sorted(result.rows.items())},
    }
    if result.failures:
        raise dg.Failure(
            description=f"{len(result.failures)} {result.provider} matches failed to load",
            metadata={**metadata, "failures": dg.MetadataValue.json(result.failures)},
        )
    return dg.MaterializeResult(metadata=metadata)


def _ingest_spec(provider: str, description: str) -> dict[str, Any]:
    return {
        "key": dg.AssetKey(["ingest", provider]),
        "group_name": "ingest",
        "kinds": {"python", "parquet"},
        "retry_policy": INGEST_RETRY,
        "description": f"{description} {CREDITS[provider]}",
    }


@dg.asset(**_ingest_spec("statsbomb", "StatsBomb events, lineups and 360 freeze frames."))
def ingest_statsbomb(config: StatsBombConfig) -> dg.MaterializeResult:
    selection = None if config.all_seasons else [_pair(s) for s in config.seasons]
    return _materialize(statsbomb.load(selection, workers=config.workers, force=config.force))


@dg.asset(**_ingest_spec("skillcorner", "SkillCorner broadcast tracking, 10 fps."))
def ingest_skillcorner(config: SkillCornerConfig) -> dg.MaterializeResult:
    return _materialize(
        skillcorner.load(config.matches, workers=config.workers, force=config.force)
    )


@dg.asset(**_ingest_spec("metrica", "Metrica sample games: tracking at 25 fps, events for game 3."))
def ingest_metrica(config: MetricaConfig) -> dg.MaterializeResult:
    return _materialize(metrica.load(config.games, workers=config.workers, force=config.force))


def _pair(value: str) -> tuple[str, str]:
    competition, _, season = value.partition(":")
    if not competition or not season:
        raise ValueError(f"expected COMPETITION_ID:SEASON_ID, got {value!r}")
    return competition, season


INGEST_ASSETS = {
    "statsbomb": ingest_statsbomb,
    "skillcorner": ingest_skillcorner,
    "metrica": ingest_metrica,
}


# --------------------------------------------------------------------------- #
# Ingest checks
# --------------------------------------------------------------------------- #


def schema_problems(provider: str) -> list[str]:
    """Raw files whose schema differs from the contract in raw.SCHEMAS."""
    problems = []
    for table in PROVIDER_TABLES[provider]:
        for path in sorted(raw_dir(provider, table).glob("*.parquet")):
            schema = pq.read_schema(path).remove_metadata()
            if not schema.equals(raw.SCHEMAS[table]):
                problems.append(f"{table}/{path.name}")
    return problems


def incomplete_matches(provider: str) -> list[str]:
    """Matches listed in the matches table but missing a per-match table file."""
    files = sorted(raw_dir(provider, "matches").glob("*.parquet"))
    if not files:
        return []
    match_ids = {
        mid for f in files for mid in pq.read_table(f, columns=["match_id"])["match_id"].to_pylist()
    }
    per_match = [t for t in PROVIDER_TABLES[provider] if t in raw.PER_MATCH_TABLES]
    missing = []
    for mid in sorted(match_ids):
        tables = [t for t in per_match if not match_file(provider, t, mid).exists()]
        # Metrica games 1 and 2 have no events.
        if provider == "metrica" and tables == ["events"] and mid in ("1", "2"):
            continue
        if tables:
            missing.append(f"{mid}: {', '.join(tables)}")
    return missing


def _ingest_checks(provider: str) -> list[dg.AssetChecksDefinition]:
    asset = INGEST_ASSETS[provider]

    @dg.asset_check(
        asset=asset,
        name="schema_matches_contract",
        blocking=True,
        description="Every raw Parquet file has exactly the schema in football_pipeline/raw.py.",
    )
    def schema_check() -> dg.AssetCheckResult:
        problems = schema_problems(provider)
        return dg.AssetCheckResult(
            passed=not problems,
            metadata={"files_with_wrong_schema": len(problems), "examples": problems[:10]},
        )

    @dg.asset_check(
        asset=asset,
        name="every_match_complete",
        blocking=True,
        description="Every match in the matches table has all of its per-match files.",
    )
    def complete_check() -> dg.AssetCheckResult:
        missing = incomplete_matches(provider)
        return dg.AssetCheckResult(
            passed=not missing,
            metadata={"incomplete_matches": len(missing), "examples": missing[:10]},
        )

    return [schema_check, complete_check]


# --------------------------------------------------------------------------- #
# Action values (VAEP, xT)
# --------------------------------------------------------------------------- #


class ActionValuesConfig(dg.Config):
    workers: int = 4
    force_spadl: bool = False


@dg.asset(
    key=dg.AssetKey(["derived", "action_values"]),
    group_name="models",
    kinds={"python", "xgboost", "parquet"},
    deps=[ingest_statsbomb],
    retry_policy=dg.RetryPolicy(max_retries=1, delay=60),
    description=(
        "VAEP and xT for every StatsBomb action, via socceraction (see "
        f"football_pipeline/valuation.py). {CREDITS['statsbomb']}"
    ),
)
def action_values(config: ActionValuesConfig) -> dg.MaterializeResult:
    return dg.MaterializeResult(
        metadata=valuation.run(force_spadl=config.force_spadl, workers=config.workers)
    )


# --------------------------------------------------------------------------- #
# Raw tables (lineage between ingest and dbt sources)
# --------------------------------------------------------------------------- #

RAW_TABLE_SPECS = [
    dg.AssetSpec(
        key=dg.AssetKey(["raw", table]),
        group_name="raw",
        kinds={"parquet"},
        description=f"data/raw/<provider>/{table}/*.parquet, written by the ingest assets.",
        deps=[INGEST_ASSETS[p] for p, tables in PROVIDER_TABLES.items() if table in tables],
    )
    for table in raw.SCHEMAS
]


# --------------------------------------------------------------------------- #
# dbt
# --------------------------------------------------------------------------- #

dbt_project = DbtProject(project_dir=DBT_DIR, profiles_dir=DBT_DIR)
dbt_project.prepare_if_dev()


def _manifest_is_stale() -> bool:
    manifest = dbt_project.manifest_path
    if not manifest.exists():
        return True
    built = manifest.stat().st_mtime
    sources = [DBT_DIR / "dbt_project.yml"]
    for folder in ("models", "macros", "tests", "seeds"):
        sources += [p for p in (DBT_DIR / folder).rglob("*") if p.is_file()]
    return any(p.stat().st_mtime > built for p in sources)


if _manifest_is_stale():
    # Fresh clone, CI, or dbt files changed: rebuild the manifest so the dbt
    # assets match the project.
    dbt_project.preparer.prepare(dbt_project)


class FootballDbtTranslator(DagsterDbtTranslator):
    """Sources map to raw/<table>; models get a <layer>/<name> key and group."""

    def get_asset_key(self, dbt_resource_props: Mapping[str, Any]) -> dg.AssetKey:
        if dbt_resource_props["resource_type"] == "source":
            return dg.AssetKey([dbt_resource_props["source_name"], dbt_resource_props["name"]])
        return dg.AssetKey([_layer(dbt_resource_props), dbt_resource_props["name"]])

    def get_group_name(self, dbt_resource_props: Mapping[str, Any]) -> str | None:
        return _layer(dbt_resource_props)


def _layer(props: Mapping[str, Any]) -> str:
    fqn = props.get("fqn") or []
    return fqn[1] if len(fqn) > 2 else "dbt"


@dbt_assets(
    manifest=dbt_project.manifest_path,
    project=dbt_project,
    dagster_dbt_translator=FootballDbtTranslator(
        settings=DagsterDbtTranslatorSettings(enable_asset_checks=True)
    ),
    retry_policy=DBT_RETRY,
)
def football_dbt(context: dg.AssetExecutionContext, dbt: DbtCliResource) -> Iterator[Any]:
    yield from dbt.cli(["build"], context=context).stream()


@dg.asset(
    key=["derived", "xg_model_json"],
    deps=[dg.AssetKey(["marts", "shot_xg"])],
    group_name="derived",
    kinds={"python", "json"},
    description=(
        "The logistic xG model as JSON for the app's xG playground: coefficients, "
        "parity examples, out-of-fold scores against StatsBomb's xG, and real "
        "conversion rates by pitch location."
    ),
)
def xg_model_json() -> dg.MaterializeResult:
    import json

    from football_pipeline.paths import REPO_ROOT
    from football_pipeline.xg import MODEL_VERSION
    from football_pipeline.xg_export import build_app_model

    model = build_app_model(
        data_dir() / "warehouse.duckdb", data_dir() / "models" / f"{MODEL_VERSION}.joblib"
    )
    out = REPO_ROOT / "app" / "src" / "data" / "xg-model.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(model, indent=1) + "\n")
    ev = model["evaluation"]
    return dg.MaterializeResult(
        metadata={
            "path": str(out.relative_to(REPO_ROOT)),
            "training_shots": model["training_shots"],
            "brier_logistic": round(ev["brier"]["logistic"], 4),
            "brier_statsbomb": round(ev["brier"]["statsbomb"], 4),
        }
    )


# --------------------------------------------------------------------------- #
# Job, schedule, definitions
# --------------------------------------------------------------------------- #

daily_job = dg.define_asset_job(
    name="daily_refresh",
    selection=(
        dg.AssetSelection.groups("ingest")
        | dg.AssetSelection.assets(action_values, football_dbt, xg_model_json)
    ),
    description="Load every provider, then build and test the dbt project.",
    # Run-level retries (enabled in dagster.yaml) resume from the failed step.
    tags={"dagster/max_retries": 2, "dagster/retry_strategy": "FROM_FAILURE"},
)

daily_schedule = dg.ScheduleDefinition(
    job=daily_job,
    cron_schedule="0 5 * * *",
    execution_timezone="Europe/Copenhagen",
    default_status=dg.DefaultScheduleStatus.RUNNING,
)

SCHEDULE_INFO = {
    "schedule_cron": daily_schedule.cron_schedule
    if isinstance(daily_schedule.cron_schedule, str)
    else "; ".join(daily_schedule.cron_schedule),
    "schedule_timezone": daily_schedule.execution_timezone or "UTC",
    "job_name": daily_job.name,
}


def _record_status(context: dg.RunStatusSensorContext) -> dg.SkipReason | None:
    """Copy run history into the warehouse for the app's pipeline page."""
    try:
        status.sync_status(
            context.instance, data_dir() / "warehouse.duckdb", defs, info=SCHEDULE_INFO
        )
    except duckdb.IOException as err:
        # Another process (an open notebook, a dbt run) holds the warehouse.
        # The next sync re-reads every recent run, so nothing is lost.
        return dg.SkipReason(f"Warehouse busy, status not synced: {err}")
    # With a database configured, publish straight after, so the app shows this run.
    if os.environ.get("DATABASE_URL"):
        result = publish.publish(data_dir() / "warehouse.duckdb", os.environ["DATABASE_URL"])
        context.log.info(f"Published {len(result.tables)} tables to Postgres")
    return None


@dg.run_status_sensor(
    run_status=dg.DagsterRunStatus.SUCCESS,
    monitored_jobs=[daily_job],
    default_status=dg.DefaultSensorStatus.RUNNING,
    description=(
        "After a successful daily run, copy run history into the warehouse and, "
        "when DATABASE_URL is set, publish the app tables to Postgres."
    ),
)
def record_success(context: dg.RunStatusSensorContext) -> dg.SkipReason | None:
    return _record_status(context)


@dg.run_failure_sensor(
    monitored_jobs=[daily_job],
    default_status=dg.DefaultSensorStatus.RUNNING,
    description=(
        "After a failed daily run, copy run history into the warehouse and, "
        "when DATABASE_URL is set, publish so the app shows the failure."
    ),
)
def record_failure(context: dg.RunFailureSensorContext) -> dg.SkipReason | None:
    return _record_status(context)


defs = dg.Definitions(
    assets=[*INGEST_ASSETS.values(), *RAW_TABLE_SPECS, action_values, football_dbt, xg_model_json],
    asset_checks=[c for p in INGEST_ASSETS for c in _ingest_checks(p)],
    jobs=[daily_job],
    schedules=[daily_schedule],
    sensors=[record_success, record_failure],
    resources={"dbt": DbtCliResource(project_dir=dbt_project, profiles_dir=str(DBT_DIR))},
)
