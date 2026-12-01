import gzip
from pathlib import Path

import pandas as pd
from statsbomb_fixture import fixture_paths

from football_pipeline import raw, valuation


def _setup(data: Path) -> None:
    # The trimmed StatsBomb test match, downloaded on first use (see statsbomb_fixture).
    events = data / "downloads" / "statsbomb" / "events" / "3869685.json"
    events.parent.mkdir(parents=True)
    events.write_bytes(gzip.decompress(fixture_paths()["events"].read_bytes()))
    raw.write_table(
        raw.to_table(
            "matches", [{"provider": "statsbomb", "match_id": "3869685", "home_team_id": "779"}]
        ),
        data / "raw" / "statsbomb" / "matches" / "43_106.parquet",
    )


def test_spadl_and_values(isolated_data_dir: Path) -> None:
    _setup(isolated_data_dir)
    stats = valuation.run(workers=1)
    assert stats["matches_converted"] == 1
    assert stats["actions_valued"] > 200  # 400 StatsBomb events become ~240 SPADL actions

    out = pd.read_parquet(isolated_data_dir / "derived" / "action_values" / "action_values.parquet")
    assert out["action_id"].is_unique
    assert out["p_scores"].between(0, 1).all() and out["p_concedes"].between(0, 1).all()
    # Our convention: the acting team attacks left to right, so shots start near goal.
    shots = out[out["type_name"] == "shot"]
    assert len(shots) == 2 and (shots["start_x"] > 80).all()
    # The fixture stops before the first goal, so xT can't be fitted and stays empty.
    assert out["xt_value"].isna().all()
    # One match: no other match to train on, so values are in sample.
    assert not out["is_out_of_fold"].any()

    # The SPADL conversion is cached; a second run converts nothing.
    assert valuation.run(workers=1)["matches_converted"] == 0
