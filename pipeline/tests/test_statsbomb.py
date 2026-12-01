import gzip
import json
from pathlib import Path
from typing import Any

import httpx
import polars as pl
import pyarrow as pa
import pytest
from statsbomb_fixture import MATCH_ID, fixture_paths

from football_pipeline import raw
from football_pipeline.loaders import statsbomb as sb


def _fixture(name: str) -> Path:
    """The trimmed test match, downloaded from StatsBomb on first use (see statsbomb_fixture)."""
    return fixture_paths()[name]


@pytest.fixture(scope="module")
def tables() -> dict[str, pa.Table]:
    return sb.parse_match(
        MATCH_ID, _fixture("events"), _fixture("lineups"), _fixture("three-sixty")
    )


# --------------------------------------------------------------------------- #
# parse_match
# --------------------------------------------------------------------------- #


def test_tables_follow_the_raw_contract(tables: dict[str, pa.Table]) -> None:
    assert set(tables) == {"periods", "lineups", "player_positions", "freeze_frames", "events"}
    for name, table in tables.items():
        assert table.schema == raw.SCHEMAS[name], name
        assert set(table.column("match_id").to_pylist()) <= {MATCH_ID}
        assert set(table.column("provider").to_pylist()) <= {"statsbomb"}


def test_events(tables: dict[str, pa.Table]) -> None:
    events = pl.from_arrow(tables["events"])
    assert isinstance(events, pl.DataFrame)
    assert events["event_id"].is_unique().all()
    assert events["event_index"].to_list() == list(range(events.height))
    assert events["raw_event"].null_count() == 0

    located = events.drop_nulls("coordinates_x")
    assert located["coordinates_x"].is_between(0, 1).all()
    assert located["coordinates_y"].is_between(0, 1).all()

    shots = events.filter(pl.col("event_type") == "SHOT")
    assert shots.height == 2
    assert shots["provider_xg"].null_count() == 0
    assert shots["provider_xg"].is_between(0, 1).all()
    assert events.filter(pl.col("event_type") != "SHOT")["provider_xg"].null_count() == (
        events.height - shots.height
    )


def test_lineups(tables: dict[str, pa.Table]) -> None:
    lineups = pl.from_arrow(tables["lineups"])
    assert isinstance(lineups, pl.DataFrame)
    assert sorted(lineups["ground"].unique().to_list()) == ["away", "home"]
    starters = lineups.filter("is_starter").group_by("team_id").len()
    assert starters["len"].to_list() == [11, 11]
    messi = lineups.filter(pl.col("player_id") == "5503").row(0, named=True)
    assert messi["team_name"] == "Argentina"
    assert messi["jersey_no"] == 10
    assert messi["player_short_name"] == "Lionel Messi"
    assert messi["country_name"] == "Argentina"


def test_player_positions(tables: dict[str, pa.Table]) -> None:
    positions = pl.from_arrow(tables["player_positions"])
    assert isinstance(positions, pl.DataFrame)
    assert positions.height == 22  # starters only: the fixture stops before any sub
    assert set(positions["position_group"]) <= {"Goalkeeper", "Defender", "Midfielder", "Attacker"}
    keepers = positions.filter(pl.col("position_code") == "GK")
    assert keepers.height == 2
    assert (positions["start_s"] == 0).all()


def test_freeze_frames(tables: dict[str, pa.Table]) -> None:
    frames = pl.from_arrow(tables["freeze_frames"])
    events = pl.from_arrow(tables["events"])
    assert isinstance(frames, pl.DataFrame) and isinstance(events, pl.DataFrame)
    assert frames.height > 0
    assert set(frames["event_id"]) <= set(events["event_id"])
    # 360 frames include players just off the pitch (throw-ins, warm-ups by the line).
    assert frames["x"].is_between(-0.1, 1.1).all()
    assert frames["y"].is_between(-0.1, 1.15).all()
    # 360 players are anonymous, but the actor and shot freeze-frame players are named.
    assert frames["player_id"].null_count() > 0
    assert frames["player_id"].drop_nulls().len() > 0
    assert frames["is_teammate"].null_count() == 0
    # Each frame is written once, even when kloppy splits its event (foul + card).
    assert not frames.select("event_id", "team_id", "x", "y").is_duplicated().any()


# --------------------------------------------------------------------------- #
# Metadata mapping
# --------------------------------------------------------------------------- #

COMPETITIONS: list[dict[str, Any]] = [
    {
        "competition_id": 43,
        "season_id": 106,
        "country_name": "International",
        "competition_name": "FIFA World Cup",
        "competition_gender": "male",
        "competition_youth": False,
        "competition_international": True,
        "season_name": "2022",
    }
]


def _match(updated: str = "2023-01-01T00:00:00") -> dict[str, Any]:
    return {
        "match_id": int(MATCH_ID),
        "match_date": "2022-12-18",
        "kick_off": "17:00:00.000",
        "competition": {"competition_id": 43, "competition_name": "FIFA World Cup"},
        "season": {"season_id": 106, "season_name": "2022"},
        "home_team": {"home_team_id": 779, "home_team_name": "Argentina"},
        "away_team": {"away_team_id": 771, "away_team_name": "France"},
        "home_score": 3,
        "away_score": 3,
        "match_status": "available",
        "match_status_360": "available",
        "last_updated": updated,
        "last_updated_360": None,
        "competition_stage": {"id": 26, "name": "Final"},
        "stadium": {"id": 1, "name": "Lusail Stadium"},
        "referee": {"id": 2, "name": "Szymon Marciniak"},
    }


def test_matches_rows() -> None:
    (row,) = sb.matches_rows([_match()])
    assert row["match_id"] == MATCH_ID
    assert row["home_team_id"] == "779"
    assert row["competition_stage"] == "Final"
    assert row["has_360"] is True
    table = sb._matches_table([row])
    assert table.schema == raw.SCHEMAS["matches"]
    assert str(table.column("match_date")[0]) == "2022-12-18"


def test_competitions_rows() -> None:
    (row,) = sb.competitions_rows(COMPETITIONS)
    assert (row["competition_id"], row["season_id"]) == ("43", "106")
    assert row["is_international"] is True


# --------------------------------------------------------------------------- #
# End-to-end load against a fake GitHub
# --------------------------------------------------------------------------- #


class FakeRepo:
    def __init__(self) -> None:
        self.matches = [_match()]
        self.requests: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        rel = request.url.path.split("/data/", 1)[1]
        self.requests.append(rel)
        if rel == "competitions.json":
            return httpx.Response(200, json=COMPETITIONS)
        if rel == "matches/43/106.json":
            return httpx.Response(200, json=self.matches)
        for kind in ("events", "lineups", "three-sixty"):
            if rel == f"{kind}/{MATCH_ID}.json":
                return httpx.Response(200, content=gzip.decompress(_fixture(kind).read_bytes()))
        return httpx.Response(404)


@pytest.fixture
def fake_repo(monkeypatch: pytest.MonkeyPatch) -> FakeRepo:
    repo = FakeRepo()
    monkeypatch.setattr(
        sb, "_client", lambda: httpx.Client(transport=httpx.MockTransport(repo.handler))
    )
    return repo


def test_load_writes_every_table_and_is_incremental(
    fake_repo: FakeRepo, isolated_data_dir: Path
) -> None:
    result = sb.load([("43", "106")], workers=1)
    assert result.failures == {}
    assert result.matches_loaded == 1
    assert result.rows["events"] == 411

    root = isolated_data_dir / "raw" / "statsbomb"
    for table in ("periods", "lineups", "player_positions", "freeze_frames", "events"):
        assert (root / table / f"match_id={MATCH_ID}.parquet").exists(), table
    assert (root / "competitions" / "competitions.parquet").exists()
    matches = pl.read_parquet(root / "matches" / "43_106.parquet")
    assert matches["match_id"].to_list() == [MATCH_ID]
    assert json.loads(
        (isolated_data_dir / "downloads" / "statsbomb" / "competitions.json").read_text()
    )

    # Second run: nothing changed upstream, so nothing is re-downloaded or re-parsed.
    fake_repo.requests.clear()
    again = sb.load([("43", "106")], workers=1)
    assert (again.matches_loaded, again.matches_skipped) == (0, 1)
    assert fake_repo.requests == ["competitions.json", "matches/43/106.json"]

    # Upstream update: the match is downloaded and parsed again.
    fake_repo.matches = [_match(updated="2024-06-01T00:00:00")]
    fake_repo.requests.clear()
    updated = sb.load([("43", "106")], workers=1)
    assert updated.matches_loaded == 1
    assert f"events/{MATCH_ID}.json" in fake_repo.requests


def test_failed_match_is_retried(fake_repo: FakeRepo, monkeypatch: pytest.MonkeyPatch) -> None:
    real_parse = sb.parse_match

    def boom(*_: object, **__: object) -> None:
        raise RuntimeError("parse failed")

    monkeypatch.setattr(sb, "parse_match", boom)
    first = sb.load([("43", "106")], workers=1)
    assert set(first.failures) == {MATCH_ID}

    monkeypatch.setattr(sb, "parse_match", real_parse)
    second = sb.load([("43", "106")], workers=1)
    assert second.matches_loaded == 1


def test_unknown_season_is_rejected(fake_repo: FakeRepo) -> None:
    with pytest.raises(ValueError, match="Not in StatsBomb open data"):
        sb.load([("1", "1")], workers=1)


# --------------------------------------------------------------------------- #
# Live check against the real repository (skipped in CI)
# --------------------------------------------------------------------------- #


@pytest.mark.network
def test_live_single_match() -> None:
    result = sb.load([("43", "106")], workers=1, limit=1)
    assert result.failures == {}
    assert result.matches_loaded == 1
    assert result.rows["events"] > 2000


def test_playerless_360_frames_are_dropped(tmp_path: Path) -> None:
    # Regression: match 3930167 has 360 frames on "Referee Ball-Drop" and
    # "Own Goal For" events, which crash kloppy's freeze-frame parsing.
    events = [
        {"id": "a", "player": {"id": 1}},
        {"id": "b", "type": {"name": "Referee Ball-Drop"}},
    ]
    frames = [{"event_uuid": "a"}, {"event_uuid": "b"}]
    (tmp_path / "e.json").write_text(json.dumps(events))
    with gzip.open(tmp_path / "f.json.gz", "wt") as fh:
        json.dump(frames, fh)
    kept = json.loads(sb._usable_three_sixty(tmp_path / "e.json", tmp_path / "f.json.gz"))
    assert kept == [{"event_uuid": "a"}]
