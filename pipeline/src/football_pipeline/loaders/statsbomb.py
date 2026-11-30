"""StatsBomb open data → raw Parquet, via kloppy.

Data: StatsBomb open data (https://github.com/hudl/open-data). Use of the data
is subject to the StatsBomb user agreement in that repository's LICENSE.pdf.

Flow per competition-season:
1. Download matches/<competition>/<season>.json (always, it is small).
2. Work out which matches are new or were updated upstream since the last run.
3. For each of those, download events, lineups and 360 files (cached on disk),
   parse with kloppy and write one Parquet file per raw table per match.
4. Write the matches table for the competition-season.

Writing ``events`` last marks a match as complete, so an interrupted run picks
up where it stopped.
"""

from __future__ import annotations

import io
import json
import logging
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import httpx
import polars as pl
import pyarrow as pa
import pyarrow.parquet as pq
from kloppy import statsbomb
from kloppy.domain import EventDataset

from football_pipeline import download, raw
from football_pipeline import kloppy_tables as kt
from football_pipeline.loaders._common import (
    LoadResult,
    remove_match,
    run_matches,
    write_match_tables,
)
from football_pipeline.loaders._common import match_file as _match_file
from football_pipeline.paths import downloads_dir, raw_dir

log = logging.getLogger(__name__)

PROVIDER = "statsbomb"
REPOSITORY = "hudl/open-data"
DONE_MARKER = "events"

# Default selection: full league seasons (needed for per-90 percentiles) plus the
# recent tournaments that come with 360 freeze frames. Pairs are
# (competition_id, season_id) from competitions.json.
DEFAULT_SELECTION: tuple[tuple[str, str], ...] = (
    ("2", "27"),  # Premier League 2015/16
    ("11", "27"),  # La Liga 2015/16
    ("12", "27"),  # Serie A 2015/16
    ("9", "27"),  # 1. Bundesliga 2015/16
    ("7", "27"),  # Ligue 1 2015/16
    ("9", "281"),  # 1. Bundesliga 2023/24 (360)
    ("43", "106"),  # FIFA World Cup 2022 (360)
    ("55", "43"),  # UEFA Euro 2020 (360)
    ("55", "282"),  # UEFA Euro 2024 (360)
)

_client = download.client


def _download(http: httpx.Client, rel_path: str, *, refresh: bool = False) -> Path:
    """Fetch data/<rel_path> from the repo into the downloads cache."""
    return download.fetch(
        http,
        download.github_url(REPOSITORY, f"data/{rel_path}"),
        downloads_dir(PROVIDER) / rel_path,
        refresh=refresh,
    )


def match_file(table: str, match_id: str) -> Path:
    return _match_file(PROVIDER, table, match_id)


# --------------------------------------------------------------------------- #
# Competitions and matches
# --------------------------------------------------------------------------- #


def competitions_rows(competitions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "provider": PROVIDER,
            "competition_id": str(c["competition_id"]),
            "season_id": str(c["season_id"]),
            "competition_name": c["competition_name"],
            "season_name": c["season_name"],
            "country_name": c.get("country_name"),
            "gender": c.get("competition_gender"),
            "is_youth": c.get("competition_youth"),
            "is_international": c.get("competition_international"),
        }
        for c in competitions
    ]


def _name(obj: dict[str, Any] | None) -> str | None:
    return obj.get("name") if obj else None


def matches_rows(matches: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = []
    for m in matches:
        updated = max(m.get("last_updated") or "", m.get("last_updated_360") or "")
        rows.append(
            {
                "provider": PROVIDER,
                "match_id": str(m["match_id"]),
                "competition_id": str(m["competition"]["competition_id"]),
                "season_id": str(m["season"]["season_id"]),
                "match_date": m.get("match_date"),
                "kick_off": m.get("kick_off"),
                "home_team_id": str(m["home_team"]["home_team_id"]),
                "home_team_name": m["home_team"]["home_team_name"],
                "away_team_id": str(m["away_team"]["away_team_id"]),
                "away_team_name": m["away_team"]["away_team_name"],
                "home_score": m.get("home_score"),
                "away_score": m.get("away_score"),
                "competition_stage": _name(m.get("competition_stage")),
                "stadium_name": _name(m.get("stadium")),
                "referee_name": _name(m.get("referee")),
                "has_event_data": m.get("match_status") == "available",
                "has_360": m.get("match_status_360") == "available",
                "has_tracking": False,
                "source_updated_at": updated or None,
            }
        )
    return rows


def _matches_table(rows: list[dict[str, Any]]) -> pa.Table:
    if not rows:
        return raw.to_table("matches", [])
    df = pl.DataFrame(rows, infer_schema_length=None).with_columns(
        pl.col("match_date").str.to_date()
    )
    return raw.to_table("matches", df)


# --------------------------------------------------------------------------- #
# Parsing one match
# --------------------------------------------------------------------------- #


def _provider_xg(event: Any) -> float | None:
    for stat in getattr(event, "statistics", None) or []:
        if stat.name == "xG":
            return float(stat.value)
    return None


def _usable_three_sixty(event_path: Path, three_sixty_path: Path) -> bytes:
    """360 frames minus those attached to events without a player.

    kloppy (3.19) adds the event's player to every freeze frame. For player-less
    events such as "Referee Ball-Drop" or "Own Goal For" it adds a None player
    and later crashes. Those frames carry nothing we use, so drop them.
    """
    playerless = {e["id"] for e in download.read_json(event_path) if "player" not in e}
    frames = [f for f in download.read_json(three_sixty_path) if f["event_uuid"] not in playerless]
    return json.dumps(frames).encode()


def _is_named(player: Any) -> bool:
    """False for placeholder players kloppy creates for anonymous 360 positions."""
    team = player.team
    return team is not None and team.get_player_by_id(player.player_id) is not None


def _lineup_extras(lineup_path: Path) -> dict[str, dict[str, Any]]:
    """Nickname ("Lionel Messi" rather than the full legal name) and country."""
    extras = {}
    for team in download.read_json(lineup_path):
        for p in team["lineup"]:
            extras[str(p["player_id"])] = {
                "player_short_name": p.get("player_nickname") or p.get("player_name"),
                "country_name": (p.get("country") or {}).get("name"),
            }
    return extras


def _lineups_table(rows: list[dict[str, Any]]) -> pa.Table:
    return raw.to_table("lineups", kt.with_dates(rows, "birth_date"))


def parse_match(
    match_id: str,
    event_path: Path,
    lineup_path: Path,
    three_sixty_path: Path | None = None,
) -> dict[str, pa.Table]:
    """Parse one match with kloppy into the raw tables."""
    dataset: EventDataset = statsbomb.load(
        event_data=str(event_path),
        lineup_data=str(lineup_path),
        three_sixty_data=(
            io.BytesIO(_usable_three_sixty(event_path, three_sixty_path))
            if three_sixty_path
            else None
        ),
        coordinates=raw.COORDINATE_SYSTEM,
    )
    meta = dataset.metadata
    base = {"provider": PROVIDER, "match_id": match_id}
    return {
        "periods": raw.to_table("periods", kt.periods_rows(meta, base)),
        "lineups": _lineups_table(kt.lineups_rows(meta, base, _lineup_extras(lineup_path))),
        "player_positions": raw.to_table("player_positions", kt.position_spells(meta, base)),
        "freeze_frames": raw.to_table(
            "freeze_frames", kt.freeze_frame_rows(dataset, base, _is_named)
        ),
        "events": raw.to_table("events", kt.events_frame(dataset, base, provider_xg=_provider_xg)),
    }


def load_match(match_id: str, has_360: bool) -> dict[str, int]:
    """Download (if needed), parse and write one match. Returns row counts."""
    with _client() as http:
        event_path = _download(http, f"events/{match_id}.json")
        lineup_path = _download(http, f"lineups/{match_id}.json")
        three_sixty_path = _download(http, f"three-sixty/{match_id}.json") if has_360 else None
    tables = parse_match(match_id, event_path, lineup_path, three_sixty_path)
    return write_match_tables(PROVIDER, match_id, tables, DONE_MARKER)


# --------------------------------------------------------------------------- #
# Orchestration
# --------------------------------------------------------------------------- #


def _previous_updates(path: Path) -> dict[str, str | None]:
    if not path.exists():
        return {}
    table = pq.read_table(path, columns=["match_id", "source_updated_at"])
    return dict(
        zip(
            table.column("match_id").to_pylist(),
            table.column("source_updated_at").to_pylist(),
            strict=True,
        )
    )


def _invalidate(match_id: str) -> None:
    """Upstream changed this match: drop cached downloads and old raw files."""
    for rel in ("events", "lineups", "three-sixty"):
        (downloads_dir(PROVIDER) / rel / f"{match_id}.json").unlink(missing_ok=True)
    remove_match(PROVIDER, match_id)


def load(
    selection: Iterable[tuple[str, str]] | None = DEFAULT_SELECTION,
    *,
    workers: int = 4,
    force: bool = False,
    limit: int | None = None,
) -> LoadResult:
    """Load competition-seasons into raw Parquet.

    selection: (competition_id, season_id) pairs; None loads everything available.
    force: re-parse every selected match, even if its raw files are current.
    limit: load at most this many matches per competition-season (for smoke tests).
    """
    result = LoadResult(PROVIDER)
    with _client() as http:
        competitions = download.read_json(_download(http, "competitions.json", refresh=True))
        comp_rows = competitions_rows(competitions)
        raw.write_table(
            raw.to_table("competitions", comp_rows),
            raw_dir(PROVIDER, "competitions") / "competitions.parquet",
        )
        result.competitions_written = len(comp_rows)

        available = {(r["competition_id"], r["season_id"]) for r in comp_rows}
        wanted = sorted(available) if selection is None else list(selection)
        unknown = [pair for pair in wanted if pair not in available]
        if unknown:
            raise ValueError(f"Not in StatsBomb open data: {unknown}")

        for competition_id, season_id in wanted:
            rel = f"matches/{competition_id}/{season_id}.json"
            rows = matches_rows(download.read_json(_download(http, rel, refresh=True)))
            rows.sort(key=lambda r: (r["match_date"] or "", r["match_id"]))
            if limit is not None:
                rows = rows[:limit]

            matches_path = raw_dir(PROVIDER, "matches") / f"{competition_id}_{season_id}.parquet"
            previous = _previous_updates(matches_path)

            jobs = {}
            for row in rows:
                if not row["has_event_data"]:
                    continue
                mid = row["match_id"]
                changed = mid in previous and previous[mid] != row["source_updated_at"]
                if changed:
                    _invalidate(mid)
                if force or changed or not match_file(DONE_MARKER, mid).exists():
                    jobs[mid] = (load_match, (mid, row["has_360"]))
            result.matches_seen += len(rows)
            result.matches_skipped += len(rows) - len(jobs)
            log.info(
                "StatsBomb %s/%s: %d matches, %d to load",
                competition_id,
                season_id,
                len(rows),
                len(jobs),
            )
            run_matches(jobs, workers, result)

            # Only record upstream timestamps for matches that loaded, so a
            # failed match is retried next run.
            ok = [r for r in rows if r["match_id"] not in result.failures]
            raw.write_table(_matches_table(ok), matches_path)
    return result
