"""Turn kloppy datasets into raw-layer rows and frames, the same way for every provider."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import polars as pl
from kloppy.domain import (
    EventDataset,
    Metadata,
    Orientation,
    PositionType,
    TrackingDataset,
)

Row = dict[str, Any]


def seconds(td: timedelta | None) -> float | None:
    return td.total_seconds() if td is not None else None


def _timestamp_s(column: str) -> pl.Expr:
    return (pl.col(column).dt.total_microseconds() / 1e6).alias(f"{column}_s")


def position_group(position: PositionType) -> str:
    """Goalkeeper, Defender, Midfielder or Attacker (kloppy's top-level groups)."""
    root = position
    while root.parent is not None:
        root = root.parent
    return root.long_name


def position_fields(position: PositionType | None) -> Row:
    if position is None or position == PositionType.Unknown:
        return {"position": None, "position_code": None, "position_group": None}
    return {
        "position": position.long_name,
        "position_code": position.code,
        "position_group": position_group(position),
    }


def periods_rows(meta: Metadata, base: Row) -> list[Row]:
    return [
        {**base, "period_id": p.id, "duration_s": seconds(p.end_timestamp - p.start_timestamp)}
        for p in meta.periods
    ]


def lineups_rows(meta: Metadata, base: Row, extras: dict[str, Row] | None = None) -> list[Row]:
    """One row per squad player. extras adds provider-only fields by player_id
    (player_short_name, birth_date as ISO text, country_name)."""
    extras = extras or {}
    rows = []
    for team in meta.teams:
        for player in team.players:
            start = player.starting_position
            rows.append(
                {
                    **base,
                    "team_id": team.team_id,
                    "team_name": team.name,
                    "ground": team.ground.value if team.ground else None,
                    "player_id": player.player_id,
                    "player_name": player.name,
                    "jersey_no": player.jersey_no,
                    "is_starter": bool(player.starting),
                    "starting_position": (
                        start.code if start and start != PositionType.Unknown else None
                    ),
                    **extras.get(player.player_id, {}),
                }
            )
    return rows


def with_dates(rows: list[Row], *columns: str) -> pl.DataFrame | list[Row]:
    """Rows as a frame with ISO date strings parsed, ready for raw.to_table."""
    if not rows:
        return rows
    df = pl.DataFrame(rows, infer_schema_length=None)
    return df.with_columns(
        pl.col(c).cast(pl.String).str.to_date(strict=False) for c in columns if c in df.columns
    )


def position_spells(meta: Metadata, base: Row) -> list[Row]:
    """Spells from kloppy's per-player position timeline (empty if the provider has none)."""
    rows = []
    for team in meta.teams:
        for player in team.players:
            if not player.positions:
                continue
            for start, end, position in player.positions.ranges():
                if position is None:  # off the pitch
                    continue
                rows.append(
                    {
                        **base,
                        "team_id": team.team_id,
                        "player_id": player.player_id,
                        **position_fields(position),
                        "start_period_id": start.period.id,
                        "start_s": seconds(start.timestamp),
                        "end_period_id": end.period.id if end is not None else None,
                        "end_s": seconds(end.timestamp) if end is not None else None,
                    }
                )
    return rows


def events_frame(
    dataset: EventDataset, base: Row, **named_columns: Callable[[Any], Any]
) -> pl.DataFrame:
    """Events with the acting team attacking left to right, plus raw_event as JSON."""
    if dataset.metadata.orientation != Orientation.ACTION_EXECUTING_TEAM:
        dataset = dataset.transform(to_orientation=Orientation.ACTION_EXECUTING_TEAM)
    return dataset.to_df(
        "*",
        engine="polars",
        raw_event=lambda e: json.dumps(e.raw_event, separators=(",", ":"), default=str),
        **named_columns,
    ).with_columns(
        *(pl.lit(v).alias(k) for k, v in base.items()),
        pl.int_range(pl.len(), dtype=pl.Int64).alias("event_index"),
        _timestamp_s("timestamp"),
        _timestamp_s("end_timestamp"),
    )


def freeze_frame_rows(
    dataset: EventDataset, base: Row, is_named: Callable[[Any], bool]
) -> list[Row]:
    """Player positions attached to events. is_named(player) is False for anonymous players.

    kloppy splits some events in two with the same event_id (foul + card), so
    each event_id's frame is written once.
    """
    rows: list[Row] = []
    seen: set[str] = set()
    for event in dataset.events:
        frame = event.freeze_frame
        if frame is None or event.event_id in seen:
            continue
        seen.add(event.event_id)
        actor_team = event.team.team_id if event.team else None
        for player, pdata in frame.players_data.items():
            if pdata.coordinates is None:
                continue
            team_id = player.team.team_id if player.team else None
            rows.append(
                {
                    **base,
                    "event_id": event.event_id,
                    "player_id": player.player_id if is_named(player) else None,
                    "team_id": team_id,
                    "is_teammate": team_id == actor_team if team_id and actor_team else None,
                    "x": pdata.coordinates.x,
                    "y": pdata.coordinates.y,
                }
            )
    return rows


def tracking_frames(dataset: TrackingDataset, base: Row) -> tuple[pl.DataFrame, pl.DataFrame]:
    """(tracking_frames, tracking_players) with the home team attacking left to right."""
    if dataset.metadata.orientation != Orientation.STATIC_HOME_AWAY:
        dataset = dataset.transform(to_orientation=Orientation.STATIC_HOME_AWAY)
    wide = dataset.to_df(engine="polars").with_columns(_timestamp_s("timestamp"))
    lits = [pl.lit(v).alias(k) for k, v in base.items()]
    keys = ["period_id", "frame_id", "timestamp_s"]

    def coord(name: str, alias: str) -> pl.Expr:
        if name not in wide.columns:
            return pl.lit(None, dtype=pl.Float64).alias(alias)
        return pl.col(name).cast(pl.Float64).fill_nan(None).alias(alias)

    frames = wide.select(
        *lits,
        *keys,
        pl.col("ball_state").cast(pl.String),
        pl.col("ball_owning_team_id").cast(pl.String),
        coord("ball_x", "ball_x"),
        coord("ball_y", "ball_y"),
        coord("ball_z", "ball_z"),
    )

    parts = []
    for team in dataset.metadata.teams:
        for player in team.players:
            pid = player.player_id
            if f"{pid}_x" not in wide.columns:
                continue
            parts.append(
                wide.select(
                    *keys,
                    pl.lit(team.team_id).alias("team_id"),
                    pl.lit(pid).alias("player_id"),
                    coord(f"{pid}_x", "x"),
                    coord(f"{pid}_y", "y"),
                ).drop_nulls(["x", "y"])
            )
    players = (
        pl.concat(parts).with_columns(lits).sort("period_id", "frame_id", "team_id", "player_id")
        if parts
        else pl.DataFrame()
    )
    return frames, players


def presence_spells(
    players: pl.DataFrame, base: Row, positions: dict[str, PositionType | None]
) -> list[Row]:
    """On-pitch spells from tracking: first to last frame each player is tracked, per period.

    For providers that give no substitution times. A player sent off and a
    player who briefly leaves the frame look the same, so this is an
    approximation.
    """
    if players.is_empty():
        return []
    spans = players.group_by("team_id", "player_id", "period_id").agg(
        pl.col("timestamp_s").min().alias("start_s"),
        pl.col("timestamp_s").max().alias("end_s"),
    )
    return [
        {
            **base,
            "team_id": r["team_id"],
            "player_id": r["player_id"],
            **position_fields(positions.get(r["player_id"])),
            "start_period_id": r["period_id"],
            "start_s": r["start_s"],
            "end_period_id": r["period_id"],
            "end_s": r["end_s"],
        }
        for r in spans.sort("team_id", "player_id", "period_id").iter_rows(named=True)
    ]


def starters_from_tracking(players: pl.DataFrame, within_s: float = 5.0) -> set[str]:
    """Players tracked within the first seconds of period 1's tracking."""
    first_half = players.filter(pl.col("period_id") == 1) if not players.is_empty() else players
    if first_half.is_empty():
        return set()
    start = first_half["timestamp_s"].min()
    first = first_half.filter(pl.col("timestamp_s") <= start + within_s)  # type: ignore[operator]
    return set(first["player_id"].unique().to_list())


ID_COLUMNS = (
    "team_id",
    "player_id",
    "receiver_player_id",
    "ball_owning_team",
    "ball_owning_team_id",
    "home_team_id",
    "away_team_id",
)


def scope_ids(df: pl.DataFrame, prefix: str) -> pl.DataFrame:
    """Prefix team and player ids, for providers whose ids repeat across matches."""
    return df.with_columns(
        (pl.lit(prefix) + pl.col(c).cast(pl.String)).alias(c) for c in ID_COLUMNS if c in df.columns
    )
