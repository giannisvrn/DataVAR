from pathlib import Path

import polars as pl
import pyarrow.parquet as pq
import pytest

from football_pipeline import raw


def test_to_table_adds_missing_columns_and_drops_extras() -> None:
    df = pl.DataFrame({"provider": ["x"], "match_id": ["1"], "period_id": [1], "junk": [True]})
    table = raw.to_table("periods", df)
    assert table.schema == raw.SCHEMAS["periods"]
    assert table.column("duration_s").to_pylist() == [None]


def test_to_table_from_empty_rows() -> None:
    table = raw.to_table("freeze_frames", [])
    assert table.num_rows == 0
    assert table.schema == raw.SCHEMAS["freeze_frames"]


def test_to_table_casts_types() -> None:
    table = raw.to_table("periods", [{"provider": "p", "match_id": 7, "period_id": 1}])
    assert table.column("match_id").to_pylist() == ["7"]


def test_write_table_is_atomic(tmp_path: Path) -> None:
    path = tmp_path / "a" / "b.parquet"
    raw.write_table(raw.to_table("periods", []), path)
    assert pq.read_schema(path).equals(raw.SCHEMAS["periods"])
    assert [p.name for p in path.parent.iterdir()] == ["b.parquet"]


@pytest.mark.parametrize("name", list(raw.SCHEMAS))
def test_every_schema_has_provider_first(name: str) -> None:
    assert raw.SCHEMAS[name].names[0] == "provider"
