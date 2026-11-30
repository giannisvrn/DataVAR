"""SkillCorner open data → raw Parquet, via kloppy.

Data: SkillCorner open data (https://github.com/SkillCorner/opendata), MIT
licence. SkillCorner ask to be credited wherever the data is used.

Ten A-League 2024/25 matches of broadcast tracking at 10 fps. Each match has
``<id>_match.json`` (teams, players, playing time, pitch size) and
``<id>_tracking_extrapolated.jsonl`` (players and ball per frame, stored in Git
LFS, about 90 MB each). Dynamic events and phases of play are not loaded yet.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import httpx
import polars as pl
import pyarrow as pa
from kloppy import skillcorner
from kloppy.domain import Metadata, TrackingDataset

from football_pipeline import download, raw
from football_pipeline import kloppy_tables as kt
from football_pipeline.loaders._common import LoadResult, run_matches, write_match_tables
from football_pipeline.loaders._common import match_file as _match_file
from football_pipeline.paths import downloads_dir, raw_dir

log = logging.getLogger(__name__)

PROVIDER = "skillcorner"
REPOSITORY = "SkillCorner/opendata"
DONE_MARKER = "tracking_players"
FPS = 10

_client = download.client


def _download(http: httpx.Client, rel_path: str, *, refresh: bool = False) -> Path:
    return download.fetch(
        http,
        download.github_url(REPOSITORY, f"data/{rel_path}"),
        downloads_dir(PROVIDER) / rel_path,
        refresh=refresh,
    )


def match_file(table: str, match_id: str) -> Path:
    return _match_file(PROVIDER, table, match_id)


# --------------------------------------------------------------------------- #
# Metadata
# --------------------------------------------------------------------------- #


def competition_row(match: dict[str, Any]) -> dict[str, Any]:
    edition = match["competition_edition"]
    competition = edition["competition"]
    return {
        "provider": PROVIDER,
        "competition_id": str(competition["id"]),
        "season_id": str(edition["season"]["id"]),
        "competition_name": competition["name"],
        "season_name": edition["season"]["name"],
        "country_name": competition.get("area"),
        "gender": competition.get("gender"),
        "is_youth": competition.get("age_group") not in (None, "adult"),
        "is_international": False,
    }


def _referee(match: dict[str, Any]) -> str | None:
    for ref in match.get("referees") or []:
        name = " ".join(p for p in (ref.get("first_name"), ref.get("last_name")) if p)
        if name:
            return name
    return None


def match_row(match: dict[str, Any]) -> dict[str, Any]:
    kickoff = match.get("date_time") or ""
    edition = match["competition_edition"]
    return {
        "provider": PROVIDER,
        "match_id": str(match["id"]),
        "competition_id": str(edition["competition"]["id"]),
        "season_id": str(edition["season"]["id"]),
        "match_date": kickoff[:10] or None,
        "kick_off": kickoff[11:19] or None,  # UTC
        "home_team_id": str(match["home_team"]["id"]),
        "home_team_name": match["home_team"]["name"],
        "away_team_id": str(match["away_team"]["id"]),
        "away_team_name": match["away_team"]["name"],
        "home_score": match.get("home_team_score"),
        "away_score": match.get("away_team_score"),
        "competition_stage": (match.get("competition_round") or {}).get("name"),
        "stadium_name": (match.get("stadium") or {}).get("name"),
        "referee_name": _referee(match),
        "has_event_data": False,
        "has_360": False,
        "has_tracking": True,
        "pitch_length_m": match.get("pitch_length"),
        "pitch_width_m": match.get("pitch_width"),
        "source_updated_at": None,
    }


def position_spells(match: dict[str, Any], meta: Metadata, base: dict[str, Any]) -> list[dict]:
    """One spell per player per period, from match.json playing times.

    SkillCorner gives each player one role for the match, so the position is
    the starting role (mapped through kloppy so codes match other providers).
    """
    period_start = {
        p["name"]: (p["period"], p["start_frame"]) for p in match.get("match_periods") or []
    }
    rows = []
    for player in match.get("players") or []:
        pid = str(player["id"])
        team_id = str(player["team_id"])
        kloppy_player = next(
            (pl_ for t in meta.teams for pl_ in t.players if pl_.player_id == pid), None
        )
        position = kloppy_player.starting_position if kloppy_player else None
        for spell in (player.get("playing_time") or {}).get("by_period") or []:
            if spell["name"] not in period_start:
                continue
            period_id, start_frame = period_start[spell["name"]]
            rows.append(
                {
                    **base,
                    "team_id": team_id,
                    "player_id": pid,
                    **kt.position_fields(position),
                    "start_period_id": period_id,
                    "start_s": (spell["start_frame"] - start_frame) / FPS,
                    "end_period_id": period_id,
                    "end_s": (spell["end_frame"] - start_frame) / FPS,
                }
            )
    return rows


# --------------------------------------------------------------------------- #
# Parsing one match
# --------------------------------------------------------------------------- #


def _lineup_extras(match: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {
        str(p["id"]): {"player_short_name": p.get("short_name"), "birth_date": p.get("birthday")}
        for p in match.get("players") or []
    }


def parse_match(match_id: str, match_path: Path, tracking_path: Path) -> dict[str, pa.Table]:
    dataset: TrackingDataset = skillcorner.load(
        meta_data=str(match_path),
        raw_data=str(tracking_path),
        coordinates=raw.COORDINATE_SYSTEM,
    )
    meta = dataset.metadata
    base = {"provider": PROVIDER, "match_id": match_id}
    match = download.read_json(match_path)
    frames, players = kt.tracking_frames(dataset, base)
    return {
        "periods": raw.to_table("periods", kt.periods_rows(meta, base)),
        "lineups": raw.to_table(
            "lineups",
            kt.with_dates(kt.lineups_rows(meta, base, _lineup_extras(match)), "birth_date"),
        ),
        "player_positions": raw.to_table("player_positions", position_spells(match, meta, base)),
        "tracking_frames": raw.to_table("tracking_frames", frames),
        "tracking_players": raw.to_table("tracking_players", players),
    }


def matches_table(match: dict[str, Any]) -> pa.Table:
    df = pl.DataFrame([match_row(match)], infer_schema_length=None)
    return raw.to_table("matches", df.with_columns(pl.col("match_date").str.to_date()))


def _match_row_file(match_id: str) -> Path:
    return raw_dir(PROVIDER, "matches") / f"match_id={match_id}.parquet"


def load_match(match_id: str) -> dict[str, int]:
    with _client() as http:
        match_path = _download(http, f"matches/{match_id}/{match_id}_match.json")
        tracking_path = _download(
            http, f"matches/{match_id}/{match_id}_tracking_extrapolated.jsonl"
        )
    tables = parse_match(match_id, match_path, tracking_path)
    counts = write_match_tables(PROVIDER, match_id, tables, DONE_MARKER)
    raw.write_table(matches_table(download.read_json(match_path)), _match_row_file(match_id))
    return counts


# --------------------------------------------------------------------------- #
# Orchestration
# --------------------------------------------------------------------------- #


def load(
    match_ids: Iterable[str] | None = None,
    *,
    workers: int = 2,
    force: bool = False,
) -> LoadResult:
    """Load SkillCorner matches (all of them by default) into raw Parquet."""
    result = LoadResult(PROVIDER)
    with _client() as http:
        listing = json.loads(_download(http, "matches.json", refresh=True).read_bytes())
        available = [str(m["id"]) for m in listing]
        wanted = available if match_ids is None else [str(m) for m in match_ids]
        unknown = sorted(set(wanted) - set(available))
        if unknown:
            raise ValueError(f"Not in SkillCorner open data: {unknown}")

        metas = {
            mid: json.loads(
                _download(http, f"matches/{mid}/{mid}_match.json", refresh=force).read_bytes()
            )
            for mid in wanted
        }

    jobs = {
        mid: (load_match, (mid,))
        for mid in wanted
        if force or not (match_file(DONE_MARKER, mid).exists() and _match_row_file(mid).exists())
    }
    result.matches_seen = len(wanted)
    result.matches_skipped = len(wanted) - len(jobs)
    log.info("SkillCorner: %d matches, %d to load", len(wanted), len(jobs))
    run_matches(jobs, workers, result)

    comp_rows = list(
        {
            (r["competition_id"], r["season_id"]): r for r in map(competition_row, metas.values())
        }.values()
    )
    raw.write_table(
        raw.to_table("competitions", comp_rows),
        raw_dir(PROVIDER, "competitions") / "competitions.parquet",
    )
    result.competitions_written = len(comp_rows)
    return result
