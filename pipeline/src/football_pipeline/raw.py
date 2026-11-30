"""The raw layer contract.

Every provider loader (StatsBomb, SkillCorner, Metrica, our CV pipeline) writes
these tables with exactly these schemas, so dbt staging reads one format.

Conventions:
- IDs are strings, because providers mix integer and UUID ids.
- Coordinates use kloppy's normalised system: x and y in [0, 1] across the
  pitch, y pointing down. Multiply by the match's pitch_length_m/pitch_width_m
  (105 x 68 when the provider doesn't say) for metres.
- Event coordinates: the acting team attacks left to right.
- Tracking coordinates: the home team attacks left to right for the whole match.
- Times are seconds from the start of the period (``*_s`` columns).
- events is keyed by (provider, match_id, event_index). event_id can repeat
  because kloppy splits some provider events in two (foul + card).
- Own goals are SHOT events with result OWN_GOAL, credited to the team that
  conceded. Exclude them from shot and xG work.
"""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Any

import polars as pl
import pyarrow as pa
import pyarrow.parquet as pq

COORDINATE_SYSTEM = "kloppy"
PITCH_LENGTH_M = 105.0
PITCH_WIDTH_M = 68.0

_STR = pa.string()
_F64 = pa.float64()
_I64 = pa.int64()
_BOOL = pa.bool_()

SCHEMAS: dict[str, pa.Schema] = {
    "competitions": pa.schema(
        [
            ("provider", _STR),
            ("competition_id", _STR),
            ("season_id", _STR),
            ("competition_name", _STR),
            ("season_name", _STR),
            ("country_name", _STR),
            ("gender", _STR),
            ("is_youth", _BOOL),
            ("is_international", _BOOL),
        ]
    ),
    "matches": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("competition_id", _STR),
            ("season_id", _STR),
            ("match_date", pa.date32()),
            ("kick_off", _STR),
            ("home_team_id", _STR),
            ("home_team_name", _STR),
            ("away_team_id", _STR),
            ("away_team_name", _STR),
            ("home_score", _I64),
            ("away_score", _I64),
            ("competition_stage", _STR),
            ("stadium_name", _STR),
            ("referee_name", _STR),
            ("has_event_data", _BOOL),
            ("has_360", _BOOL),
            ("has_tracking", _BOOL),
            ("pitch_length_m", _F64),
            ("pitch_width_m", _F64),
            ("source_updated_at", _STR),
        ]
    ),
    "periods": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("period_id", _I64),
            ("duration_s", _F64),
        ]
    ),
    "lineups": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("team_id", _STR),
            ("team_name", _STR),
            ("ground", _STR),
            ("player_id", _STR),
            ("player_name", _STR),
            ("player_short_name", _STR),
            ("birth_date", pa.date32()),
            ("country_name", _STR),
            ("jersey_no", _I64),
            ("is_starter", _BOOL),
            ("starting_position", _STR),
        ]
    ),
    # One row per spell a player spends on the pitch in one position. A player
    # who moves from LW to RW and is then subbed off has two rows; the end of
    # the last row is when they left the pitch. Spells may span periods
    # (StatsBomb) or be split per period (tracking providers); position is null
    # when the provider doesn't give one.
    "player_positions": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("team_id", _STR),
            ("player_id", _STR),
            ("position", _STR),
            ("position_code", _STR),
            ("position_group", _STR),
            ("start_period_id", _I64),
            ("start_s", _F64),
            ("end_period_id", _I64),
            ("end_s", _F64),
        ]
    ),
    "events": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("event_index", _I64),
            ("event_id", _STR),
            ("event_type", _STR),
            ("period_id", _I64),
            ("timestamp_s", _F64),
            ("end_timestamp_s", _F64),
            ("ball_state", _STR),
            ("ball_owning_team", _STR),
            ("team_id", _STR),
            ("player_id", _STR),
            ("coordinates_x", _F64),
            ("coordinates_y", _F64),
            ("end_coordinates_x", _F64),
            ("end_coordinates_y", _F64),
            ("result", _STR),
            ("success", _BOOL),
            ("receiver_player_id", _STR),
            ("set_piece_type", _STR),
            ("body_part_type", _STR),
            ("pass_type", _STR),
            ("duel_type", _STR),
            ("goalkeeper_type", _STR),
            ("card_type", _STR),
            ("is_under_pressure", _BOOL),
            ("is_counter_attack", _BOOL),
            ("provider_xg", _F64),
            ("raw_event", _STR),
        ]
    ),
    # Player positions at the moment of an event (StatsBomb shot freeze frames
    # and 360 frames). player_id is null for anonymous 360 players.
    "freeze_frames": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("event_id", _STR),
            ("player_id", _STR),
            ("team_id", _STR),
            ("is_teammate", _BOOL),
            ("x", _F64),
            ("y", _F64),
        ]
    ),
    # One row per tracking frame: time, game state and the ball.
    "tracking_frames": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("period_id", _I64),
            ("frame_id", _I64),
            ("timestamp_s", _F64),
            ("ball_state", _STR),
            ("ball_owning_team_id", _STR),
            ("ball_x", _F64),
            ("ball_y", _F64),
            ("ball_z", _F64),
        ]
    ),
    # One row per tracked player per frame. Players not tracked in a frame have
    # no row.
    "tracking_players": pa.schema(
        [
            ("provider", _STR),
            ("match_id", _STR),
            ("period_id", _I64),
            ("frame_id", _I64),
            ("timestamp_s", _F64),
            ("team_id", _STR),
            ("player_id", _STR),
            ("x", _F64),
            ("y", _F64),
        ]
    ),
}

# Per-match tables, one Parquet file per match: data/raw/<provider>/<table>/match_id=<id>.parquet
PER_MATCH_TABLES = (
    "periods",
    "lineups",
    "player_positions",
    "freeze_frames",
    "events",
    "tracking_frames",
    "tracking_players",
)


def to_table(name: str, data: pl.DataFrame | list[dict[str, Any]]) -> pa.Table:
    """Conform a frame to the contract: add missing columns as nulls, drop extras, cast."""
    schema = SCHEMAS[name]
    if isinstance(data, list):
        df = pl.DataFrame(data, infer_schema_length=None) if data else pl.DataFrame()
    else:
        df = data
    extra = set(df.columns) - set(schema.names)
    if extra:
        df = df.drop(sorted(extra))
    arrays = []
    for field in schema:
        if field.name in df.columns:
            arrays.append(df.get_column(field.name).to_arrow().cast(field.type))
        else:
            arrays.append(pa.nulls(df.height, type=field.type))
    return pa.Table.from_arrays(arrays, schema=schema)


def write_table(table: pa.Table, path: Path) -> None:
    """Write atomically so an interrupted run never leaves a half-written file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".parquet.tmp")
    os.close(fd)
    try:
        pq.write_table(table, tmp, compression="zstd")
        Path(tmp).replace(path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
