"""Metrica Sports sample data → raw Parquet, via kloppy.

Data: Metrica Sports sample data (https://github.com/metrica-sports/sample-data).
No formal licence; Metrica ask that public use acknowledges the source.

Three anonymised matches with tracking at 25 fps:
- Games 1 and 2: Metrica CSV tracking. Their events are in a CSV format kloppy
  can't read, so these two are tracking only.
- Game 3: EPTS (FIFA) tracking and metadata, plus JSON events.

Team and player ids in this data ("home", "home_11", "FIFATMA", ...) repeat
across games and say nothing about real identity, so every id is prefixed with
the game number ("1-home_11").
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import httpx
import polars as pl
import pyarrow as pa
from kloppy import metrica
from kloppy.domain import Ground, TrackingDataset

from football_pipeline import download, raw
from football_pipeline import kloppy_tables as kt
from football_pipeline.loaders._common import LoadResult, run_matches, write_match_tables
from football_pipeline.loaders._common import match_file as _match_file
from football_pipeline.paths import downloads_dir, raw_dir

log = logging.getLogger(__name__)

PROVIDER = "metrica"
REPOSITORY = "metrica-sports/sample-data"
DONE_MARKER = "tracking_players"
GAMES = ("1", "2", "3")
COMPETITION = {
    "provider": PROVIDER,
    "competition_id": "sample",
    "season_id": "sample",
    "competition_name": "Metrica Sports",
    "season_name": "Sample data",
    "country_name": None,
    "gender": "male",
    "is_youth": False,
    "is_international": False,
}

_client = download.client


def _files(game: str) -> dict[str, str]:
    stem = f"Sample_Game_{game}/Sample_Game_{game}"
    if game == "3":
        return {
            "meta": f"{stem}_metadata.xml",
            "tracking": f"{stem}_tracking.txt",
            "events": f"{stem}_events.json",
        }
    return {
        "home": f"{stem}_RawTrackingData_Home_Team.csv",
        "away": f"{stem}_RawTrackingData_Away_Team.csv",
    }


def _download(http: httpx.Client, rel_path: str) -> Path:
    return download.fetch(
        http,
        download.github_url(REPOSITORY, f"data/{rel_path}"),
        downloads_dir(PROVIDER) / rel_path,
    )


def match_file(table: str, match_id: str) -> Path:
    return _match_file(PROVIDER, table, match_id)


def _scoped(name: str, rows: list[dict[str, Any]] | pl.DataFrame, prefix: str) -> pa.Table:
    df = pl.DataFrame(rows, infer_schema_length=None) if isinstance(rows, list) else rows
    if df.is_empty():
        return raw.to_table(name, [])
    return raw.to_table(name, kt.scope_ids(df, prefix))


def parse_game(game: str, paths: dict[str, Path]) -> tuple[dict[str, pa.Table], dict[str, Any]]:
    """Parse one sample game. Returns (raw tables, matches row)."""
    tracking: TrackingDataset
    if game == "3":
        tracking = metrica.load_tracking_epts(
            meta_data=str(paths["meta"]),
            raw_data=str(paths["tracking"]),
            coordinates=raw.COORDINATE_SYSTEM,
        )
        events = metrica.load_event(
            event_data=str(paths["events"]),
            meta_data=str(paths["meta"]),
            coordinates=raw.COORDINATE_SYSTEM,
        )
    else:
        tracking = metrica.load_tracking_csv(
            home_data=str(paths["home"]),
            away_data=str(paths["away"]),
            coordinates=raw.COORDINATE_SYSTEM,
        )
        events = None

    meta = tracking.metadata
    base = {"provider": PROVIDER, "match_id": game}
    prefix = f"{game}-"
    frames, players = kt.tracking_frames(tracking, base)

    # Metrica's metadata is unreliable on who played when: the CSV games have no
    # lineup info, and game 3's EPTS file marks the whole squad as starting. The
    # tracking covers everyone on the pitch, so use it for starters and spells.
    starters = kt.starters_from_tracking(players)
    lineups = kt.lineups_rows(meta, base)
    for r in lineups:
        r["is_starter"] = r["player_id"] in starters
    positions = {p.player_id: p.starting_position for t in meta.teams for p in t.players}
    spells = kt.presence_spells(players, base, positions)

    tables = {
        "periods": raw.to_table("periods", kt.periods_rows(meta, base)),
        "lineups": _scoped("lineups", lineups, prefix),
        "player_positions": _scoped("player_positions", spells, prefix),
        "tracking_frames": _scoped("tracking_frames", frames, prefix),
        "tracking_players": _scoped("tracking_players", players, prefix),
    }
    if events is not None:
        tables["events"] = _scoped("events", kt.events_frame(events, base), prefix)

    home = next(t for t in meta.teams if t.ground == Ground.HOME)
    away = next(t for t in meta.teams if t.ground == Ground.AWAY)
    dims = meta.pitch_dimensions
    match = {
        "provider": PROVIDER,
        "match_id": game,
        "competition_id": COMPETITION["competition_id"],
        "season_id": COMPETITION["season_id"],
        "home_team_id": prefix + home.team_id,
        "home_team_name": home.name,
        "away_team_id": prefix + away.team_id,
        "away_team_name": away.name,
        "home_score": meta.score.home if meta.score else None,
        "away_score": meta.score.away if meta.score else None,
        "has_event_data": events is not None,
        "has_360": False,
        "has_tracking": True,
        "pitch_length_m": getattr(dims, "pitch_length", None),
        "pitch_width_m": getattr(dims, "pitch_width", None),
    }
    return tables, match


def load_game(game: str) -> dict[str, int]:
    with _client() as http:
        paths = {k: _download(http, rel) for k, rel in _files(game).items()}
    tables, match = parse_game(game, paths)
    counts = write_match_tables(PROVIDER, game, tables, DONE_MARKER)
    raw.write_table(raw.to_table("matches", [match]), _match_row_file(game))
    return counts


def _match_row_file(game: str) -> Path:
    return raw_dir(PROVIDER, "matches") / f"match_id={game}.parquet"


def load(
    games: Iterable[str] | None = None, *, workers: int = 2, force: bool = False
) -> LoadResult:
    """Load the Metrica sample games (all three by default) into raw Parquet."""
    wanted = list(GAMES) if games is None else [str(g) for g in games]
    unknown = sorted(set(wanted) - set(GAMES))
    if unknown:
        raise ValueError(f"Metrica sample games are 1, 2 and 3, not {unknown}")

    result = LoadResult(PROVIDER)
    jobs = {
        g: (load_game, (g,))
        for g in wanted
        if force or not (match_file(DONE_MARKER, g).exists() and _match_row_file(g).exists())
    }
    result.matches_seen = len(wanted)
    result.matches_skipped = len(wanted) - len(jobs)
    log.info("Metrica: %d games, %d to load", len(wanted), len(jobs))
    run_matches(jobs, workers, result)

    raw.write_table(
        raw.to_table("competitions", [COMPETITION]),
        raw_dir(PROVIDER, "competitions") / "competitions.parquet",
    )
    result.competitions_written = 1
    return result
