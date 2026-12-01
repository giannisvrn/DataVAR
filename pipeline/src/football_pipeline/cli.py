"""Command line entry point: ``uv run fdp --help``."""

from __future__ import annotations

import logging
import os
from typing import TYPE_CHECKING, Annotated

import typer

if TYPE_CHECKING:
    from football_pipeline.loaders._common import LoadResult

app = typer.Typer(no_args_is_help=True, help="DataVAR pipeline.")
load_app = typer.Typer(no_args_is_help=True, help="Load provider data into raw Parquet.")
app.add_typer(load_app, name="load")

CPU_WORKERS = max(1, min(8, (os.cpu_count() or 2) - 1))
# Tracking matches take 1-3 GB of memory each while kloppy parses them.
TRACKING_WORKERS = min(2, CPU_WORKERS)

Workers = Annotated[int, typer.Option(help="Parallel worker processes.")]
Force = Annotated[bool, typer.Option(help="Re-parse matches that are already loaded.")]


@app.callback()
def _main(verbose: Annotated[bool, typer.Option("--verbose", "-v")] = False) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)


def _parse_pair(value: str) -> tuple[str, str]:
    competition, sep, season = value.partition(":")
    if not sep or not competition or not season:
        raise typer.BadParameter(f"expected COMPETITION_ID:SEASON_ID, got {value!r}")
    return competition, season


def _report(result: LoadResult) -> bool:
    typer.echo(
        f"{result.provider} matches: {result.matches_loaded} loaded, "
        f"{result.matches_skipped} already current, {len(result.failures)} failed"
    )
    for table, n in sorted(result.rows.items()):
        typer.echo(f"  {table}: {n:,} rows")
    for mid, err in result.failures.items():
        typer.echo(f"  failed {mid}: {err}", err=True)
    return not result.failures


@load_app.command("statsbomb")
def load_statsbomb(
    season: Annotated[
        list[str] | None,
        typer.Option(
            "--season",
            "-s",
            help="COMPETITION_ID:SEASON_ID, repeatable (e.g. -s 43:106). Default: the curated set.",
        ),
    ] = None,
    all_seasons: Annotated[
        bool, typer.Option("--all", help="Load every competition-season in the open data.")
    ] = False,
    workers: Workers = CPU_WORKERS,
    force: Force = False,
    limit: Annotated[
        int | None, typer.Option(help="At most this many matches per competition-season.")
    ] = None,
) -> None:
    """StatsBomb open data → data/raw/statsbomb/. Data: StatsBomb."""
    from football_pipeline.loaders import statsbomb

    if season and all_seasons:
        raise typer.BadParameter("use either --season or --all, not both")
    if all_seasons:
        selection = None
    elif season:
        selection = [_parse_pair(s) for s in season]
    else:
        selection = list(statsbomb.DEFAULT_SELECTION)
    if not _report(statsbomb.load(selection, workers=workers, force=force, limit=limit)):
        raise typer.Exit(code=1)


@load_app.command("skillcorner")
def load_skillcorner(
    match: Annotated[
        list[str] | None,
        typer.Option("--match", "-m", help="Match id, repeatable. Default: all ten matches."),
    ] = None,
    workers: Workers = TRACKING_WORKERS,
    force: Force = False,
) -> None:
    """SkillCorner open data → data/raw/skillcorner/. Data: SkillCorner."""
    from football_pipeline.loaders import skillcorner

    if not _report(skillcorner.load(match, workers=workers, force=force)):
        raise typer.Exit(code=1)


@load_app.command("metrica")
def load_metrica(
    game: Annotated[
        list[str] | None,
        typer.Option("--game", "-g", help="Sample game 1, 2 or 3, repeatable. Default: all."),
    ] = None,
    workers: Workers = TRACKING_WORKERS,
    force: Force = False,
) -> None:
    """Metrica Sports sample data → data/raw/metrica/. Data: Metrica Sports."""
    from football_pipeline.loaders import metrica

    if not _report(metrica.load(game, workers=workers, force=force)):
        raise typer.Exit(code=1)


@load_app.command("all")
def load_all(force: Force = False) -> None:
    """Every provider with its default selection."""
    from football_pipeline.loaders import metrica, skillcorner, statsbomb

    results = [
        statsbomb.load(workers=CPU_WORKERS, force=force),
        skillcorner.load(workers=TRACKING_WORKERS, force=force),
        metrica.load(workers=TRACKING_WORKERS, force=force),
    ]
    if not all([_report(r) for r in results]):
        raise typer.Exit(code=1)


@app.command("value-actions")
def value_actions(
    workers: Workers = CPU_WORKERS,
    force_spadl: Annotated[
        bool, typer.Option(help="Re-convert every match to SPADL, not only new ones.")
    ] = False,
) -> None:
    """VAEP and xT for every StatsBomb action → data/derived/action_values/."""
    from football_pipeline import valuation

    for key, value in valuation.run(force_spadl=force_spadl, workers=workers).items():
        typer.echo(f"{key}: {value:,}")


@app.command(
    "dbt",
    context_settings={"allow_extra_args": True, "ignore_unknown_options": True},
)
def dbt(ctx: typer.Context) -> None:
    """Run dbt in pipeline/dbt against data/warehouse.duckdb, e.g. `fdp dbt build`."""
    import shutil
    import subprocess

    from football_pipeline.paths import DBT_DIR, data_dir

    data_dir().mkdir(parents=True, exist_ok=True)
    env = {
        **os.environ,
        "FDP_DATA_DIR": str(data_dir().resolve()),
        "DBT_PROFILES_DIR": str(DBT_DIR),
        "DBT_PROJECT_DIR": str(DBT_DIR),
    }
    exe = shutil.which("dbt") or "dbt"
    code = subprocess.call([exe, *(ctx.args or ["build"])], cwd=DBT_DIR, env=env)
    raise typer.Exit(code=code)


@app.command(
    "dagster",
    context_settings={"allow_extra_args": True, "ignore_unknown_options": True},
)
def dagster(ctx: typer.Context) -> None:
    """Run the Dagster CLI with DAGSTER_HOME in data/dagster, e.g. `fdp dagster dev`."""
    import shutil
    import subprocess

    from football_pipeline.paths import REPO_ROOT, data_dir

    home = (data_dir() / "dagster").resolve()
    home.mkdir(parents=True, exist_ok=True)
    shutil.copy(REPO_ROOT / "pipeline" / "dagster.yaml", home / "dagster.yaml")
    env = {**os.environ, "DAGSTER_HOME": str(home), "FDP_DATA_DIR": str(data_dir().resolve())}
    exe = shutil.which("dagster") or "dagster"
    code = subprocess.call([exe, *(ctx.args or ["dev"])], cwd=REPO_ROOT, env=env)
    raise typer.Exit(code=code)


xg_app = typer.Typer(no_args_is_help=True, help="The xG model.")
app.add_typer(xg_app, name="xg")


@xg_app.command("export")
def xg_export_cmd() -> None:
    """Write the logistic xG model to app/src/data/xg-model.json for the xG playground."""
    import json

    from football_pipeline.paths import REPO_ROOT, data_dir
    from football_pipeline.xg import MODEL_VERSION
    from football_pipeline.xg_export import build_app_model

    out = REPO_ROOT / "app" / "src" / "data" / "xg-model.json"
    model = build_app_model(
        data_dir() / "warehouse.duckdb", data_dir() / "models" / f"{MODEL_VERSION}.joblib"
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(model, indent=1) + "\n")
    typer.echo(f"Wrote {out.relative_to(REPO_ROOT)} ({len(model['examples'])} parity examples).")


@app.command("publish")
def publish_cmd(
    dsn: Annotated[
        str | None,
        typer.Option(help="Postgres connection string. Defaults to the DATABASE_URL variable."),
    ] = None,
) -> None:
    """Copy what the app reads from the warehouse to Postgres (Supabase), atomically."""
    from football_pipeline.paths import data_dir
    from football_pipeline.publish import publish, resolve_dsn

    try:
        target = resolve_dsn(dsn)
    except ValueError as err:
        typer.echo(str(err), err=True)
        raise typer.Exit(code=2) from err
    result = publish(data_dir() / "warehouse.duckdb", target)
    total = sum(result.tables.values())
    typer.echo(f"Published {len(result.tables)} tables, {total:,} rows, to the app schema.")


status_app = typer.Typer(no_args_is_help=True, help="Pipeline status for the app.")
app.add_typer(status_app, name="status")


@status_app.command("sync")
def status_sync(
    limit: Annotated[int, typer.Option(help="How many recent runs to copy.")] = 60,
) -> None:
    """Copy Dagster run history, check results and row counts into the warehouse.

    The sensors do this after every scheduled run; use this after running the
    job without the Dagster daemon (CI, `dagster job execute`).
    """
    from dagster import DagsterInstance

    from football_pipeline.paths import data_dir

    home = (data_dir() / "dagster").resolve()
    os.environ.setdefault("DAGSTER_HOME", str(home))
    home.mkdir(parents=True, exist_ok=True)

    from football_pipeline import status
    from football_pipeline.definitions import SCHEDULE_INFO, defs

    result = status.sync_status(
        DagsterInstance.get(),
        data_dir() / "warehouse.duckdb",
        defs,
        limit=limit,
        info=SCHEDULE_INFO,
    )
    typer.echo(
        f"Synced {result.runs} runs, {result.checks} check results, "
        f"{result.tables_counted} table counts."
    )


if __name__ == "__main__":
    app()
