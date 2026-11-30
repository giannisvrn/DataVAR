import gzip
from pathlib import Path

import httpx
import polars as pl
import pyarrow as pa
import pytest

from football_pipeline import download, raw
from football_pipeline import kloppy_tables as kt
from football_pipeline.loaders import metrica, skillcorner

FIXTURES = Path(__file__).parent / "fixtures"
SC = FIXTURES / "skillcorner"
MT = FIXTURES / "metrica"
SC_MATCH = "2017461"


def _df(table: pa.Table) -> pl.DataFrame:
    df = pl.from_arrow(table)
    assert isinstance(df, pl.DataFrame)
    return df


def _check_contract(tables: dict[str, pa.Table]) -> None:
    for name, table in tables.items():
        assert table.schema == raw.SCHEMAS[name], name


def _home_attacks_left(tables: dict[str, pa.Table]) -> None:
    """Static orientation: home players sit left of away players in both periods."""
    players = _df(tables["tracking_players"])
    grounds = _df(tables["lineups"]).select("team_id", "ground").unique()
    means = (
        players.join(grounds, on="team_id")
        .group_by("period_id", "ground")
        .agg(pl.col("x").mean())
        .pivot(on="ground", index="period_id", values="x")
    )
    assert means.height == 2
    assert (means["home"] < means["away"]).all()


# --------------------------------------------------------------------------- #
# Shared helpers
# --------------------------------------------------------------------------- #


def test_scope_ids_prefixes_every_id_column() -> None:
    df = pl.DataFrame({"team_id": ["home"], "player_id": ["home_1"], "x": [0.5]})
    out = kt.scope_ids(df, "2-")
    assert out.row(0) == ("2-home", "2-home_1", 0.5)


def test_presence_spells_and_starters() -> None:
    players = pl.DataFrame(
        {
            "team_id": ["a"] * 4 + ["b"] * 2,
            "player_id": ["p1", "p1", "p1", "p1", "p2", "p2"],
            "period_id": [1, 1, 2, 2, 1, 1],
            "timestamp_s": [0.0, 2700.0, 0.0, 1500.0, 1200.0, 2700.0],
        }
    )
    spells = kt.presence_spells(players, {"provider": "x", "match_id": "m"}, {})
    assert [(s["player_id"], s["start_period_id"], s["start_s"], s["end_s"]) for s in spells] == [
        ("p1", 1, 0.0, 2700.0),
        ("p1", 2, 0.0, 1500.0),
        ("p2", 1, 1200.0, 2700.0),
    ]
    assert kt.starters_from_tracking(players) == {"p1"}


# --------------------------------------------------------------------------- #
# SkillCorner
# --------------------------------------------------------------------------- #


@pytest.fixture(scope="module")
def sc_tables() -> dict[str, pa.Table]:
    return skillcorner.parse_match(
        SC_MATCH,
        SC / f"{SC_MATCH}_match.json.gz",
        SC / f"{SC_MATCH}_tracking_extrapolated.jsonl.gz",
    )


def test_skillcorner_tables(sc_tables: dict[str, pa.Table]) -> None:
    _check_contract(sc_tables)
    assert set(sc_tables) == {
        "periods",
        "lineups",
        "player_positions",
        "tracking_frames",
        "tracking_players",
    }
    players = _df(sc_tables["tracking_players"])
    # Extrapolated tracking: all 22 players in every frame.
    per_frame = players.group_by("frame_id").len()["len"]
    assert per_frame.min() == per_frame.max() == 22
    assert players["x"].is_between(-0.1, 1.1).all()
    frames = _df(sc_tables["tracking_frames"])
    assert set(frames["period_id"]) == {1, 2}
    assert frames["timestamp_s"].min() == 0
    _home_attacks_left(sc_tables)


def test_skillcorner_lineups_and_spells(sc_tables: dict[str, pa.Table]) -> None:
    lineups = _df(sc_tables["lineups"])
    assert lineups.filter("is_starter").group_by("team_id").len()["len"].to_list() == [11, 11]
    badolato = lineups.filter(pl.col("player_id") == "795521").row(0, named=True)
    assert badolato["player_short_name"] == "A. Badolato"
    assert str(badolato["birth_date"]) == "2005-02-23"
    spells = _df(sc_tables["player_positions"])
    assert spells["position_group"].null_count() == 0
    # A sub who came on in the second half (Badolato, 13 minutes).
    sub = spells.filter(pl.col("player_id") == "795521").row(0, named=True)
    assert sub["start_period_id"] == 2
    assert sub["position_code"] == "RW"
    # match.json says minutes_played 13.05 for this spell.
    assert (sub["end_s"] - sub["start_s"]) / 60 == pytest.approx(13.05, abs=0.01)


def test_skillcorner_match_row() -> None:
    row = skillcorner.match_row(download.read_json(SC / f"{SC_MATCH}_match.json.gz"))
    assert row["home_team_name"] == "Melbourne Victory Football Club"
    assert (row["home_score"], row["away_score"]) == (0, 1)
    assert row["match_date"] == "2025-05-17"
    assert row["pitch_length_m"] == 105
    table = skillcorner.matches_table(download.read_json(SC / f"{SC_MATCH}_match.json.gz"))
    assert table.schema == raw.SCHEMAS["matches"]


# --------------------------------------------------------------------------- #
# Metrica
# --------------------------------------------------------------------------- #


def _metrica_paths(game: str) -> dict[str, Path]:
    return {k: MT / f"{Path(rel).name}.gz" for k, rel in metrica._files(game).items()}


@pytest.fixture(scope="module")
def metrica_game1() -> tuple[dict[str, pa.Table], dict]:
    return metrica.parse_game("1", _metrica_paths("1"))


@pytest.fixture(scope="module")
def metrica_game3() -> tuple[dict[str, pa.Table], dict]:
    return metrica.parse_game("3", _metrica_paths("3"))


def test_metrica_csv_game(metrica_game1: tuple[dict[str, pa.Table], dict]) -> None:
    tables, match = metrica_game1
    _check_contract(tables)
    assert "events" not in tables  # kloppy can't read the CSV events
    assert match["home_team_id"] == "1-home"
    lineups = _df(tables["lineups"])
    assert lineups["player_id"].str.starts_with("1-").all()
    assert lineups.filter("is_starter").group_by("team_id").len()["len"].to_list() == [11, 11]
    frames = _df(tables["tracking_frames"])
    assert frames["ball_x"].is_nan().sum() == 0  # NaN becomes null
    _home_attacks_left(tables)


def test_metrica_game3(metrica_game3: tuple[dict[str, pa.Table], dict]) -> None:
    tables, match = metrica_game3
    _check_contract(tables)
    assert match["has_event_data"] is True
    assert match["home_team_id"] == "3-FIFATMA"
    lineups = _df(tables["lineups"])
    # The EPTS metadata marks the whole squad as starting; tracking fixes that.
    assert lineups.filter("is_starter").group_by("team_id").len()["len"].to_list() == [11, 11]
    events = _df(tables["events"])
    assert events.height == 18
    assert events["team_id"].drop_nulls().str.starts_with("3-").all()
    assert set(events["player_id"].drop_nulls()) <= set(lineups["player_id"])
    _home_attacks_left(tables)


# --------------------------------------------------------------------------- #
# End-to-end loads against fake GitHub repositories
# --------------------------------------------------------------------------- #


def _serve(fixtures: dict[str, Path]):  # type: ignore[no-untyped-def]
    requests: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        rel = request.url.path.split("/raw/master/data/", 1)[1]
        requests.append(rel)
        if rel not in fixtures:
            return httpx.Response(404)
        return httpx.Response(200, content=gzip.decompress(fixtures[rel].read_bytes()))

    return handler, requests


def test_skillcorner_load_is_incremental(
    monkeypatch: pytest.MonkeyPatch, isolated_data_dir: Path
) -> None:
    listing = gzip.compress(b'[{"id": 2017461}]')
    listing_path = isolated_data_dir.parent / "matches.json.gz"
    listing_path.write_bytes(listing)
    handler, _ = _serve(
        {
            "matches.json": listing_path,
            f"matches/{SC_MATCH}/{SC_MATCH}_match.json": SC / f"{SC_MATCH}_match.json.gz",
            f"matches/{SC_MATCH}/{SC_MATCH}_tracking_extrapolated.jsonl": SC
            / f"{SC_MATCH}_tracking_extrapolated.jsonl.gz",
        }
    )
    monkeypatch.setattr(
        skillcorner, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    result = skillcorner.load(workers=1)
    assert result.failures == {}
    assert result.matches_loaded == 1
    root = isolated_data_dir / "raw" / "skillcorner"
    assert pl.read_parquet(root / "matches" / "*.parquet")["match_id"].to_list() == [SC_MATCH]
    assert pl.read_parquet(root / "competitions" / "*.parquet")["competition_name"].to_list() == [
        "A-League"
    ]

    again = skillcorner.load(workers=1)
    assert (again.matches_loaded, again.matches_skipped) == (0, 1)
    with pytest.raises(ValueError, match="Not in SkillCorner"):
        skillcorner.load(["123"], workers=1)


def test_metrica_load(monkeypatch: pytest.MonkeyPatch, isolated_data_dir: Path) -> None:
    fixtures = {
        rel: MT / f"{Path(rel).name}.gz"
        for g in metrica.GAMES
        for rel in metrica._files(g).values()
    }
    handler, _ = _serve(fixtures)
    monkeypatch.setattr(
        metrica, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler))
    )
    result = metrica.load(["1", "3"], workers=1)
    assert result.failures == {}
    assert result.matches_loaded == 2
    matches = pl.read_parquet(isolated_data_dir / "raw" / "metrica" / "matches" / "*.parquet")
    assert sorted(matches["match_id"]) == ["1", "3"]
    assert metrica.load(["1", "3"], workers=1).matches_skipped == 2
    with pytest.raises(ValueError, match="1, 2 and 3"):
        metrica.load(["4"])


def test_lfs_pointer_is_rejected(tmp_path: Path) -> None:
    pointer = b"version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 1\n"
    http = httpx.Client(
        transport=httpx.MockTransport(lambda r: httpx.Response(200, content=pointer))
    )
    with pytest.raises(RuntimeError, match="LFS pointer"):
        download.fetch(http, "https://example.test/x", tmp_path / "x")
    assert not (tmp_path / "x").exists()
