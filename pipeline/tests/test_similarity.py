import numpy as np
import pandas as pd

from football_pipeline import similarity as sim


def _seasons() -> pd.DataFrame:
    rng = np.random.default_rng(1)
    rows = []
    for i in range(12):
        position = "Striker" if i < 6 else "Centre-back"
        base = 2.0 if position == "Striker" else 0.2
        row = {f: rng.normal(base, 0.5) for f in sim.FEATURES}
        rows.append(
            {
                "player_season_key": f"p{i}@s1",
                "player_key": f"p{i}",
                "scouting_position": position,
                "minutes_played": 2000,
                **row,
            }
        )
    df = pd.DataFrame(rows)
    # p0's other season: should never be listed as similar to p0.
    twin = df.iloc[0].copy()
    twin["player_season_key"] = "p0@s2"
    df = pd.concat([df, twin.to_frame().T], ignore_index=True)
    # A near-copy of p1 under another player: must be p1's most similar.
    clone = df.iloc[1].copy()
    clone["player_season_key"], clone["player_key"] = "c1@s1", "c1"
    clone[sim.FEATURES] = clone[sim.FEATURES].astype(float) + 0.01
    # Too few minutes: excluded.
    short = df.iloc[2].copy()
    short["player_season_key"], short["player_key"], short["minutes_played"] = "x@s1", "x", 300
    return pd.concat([df, clone.to_frame().T, short.to_frame().T], ignore_index=True)


def test_similar_players() -> None:
    out = sim.similar_players(_seasons(), top_n=5)
    assert "x@s1" not in set(out["player_season_key"]) | set(out["similar_player_season_key"])
    # Same position only.
    pos = _seasons().set_index("player_season_key")["scouting_position"]
    assert (out["similar_player_season_key"].map(pos) == out["scouting_position"]).all()
    # Never yourself, never your own other season.
    p0 = out[out["player_season_key"] == "p0@s1"]
    assert not p0["similar_player_season_key"].isin(["p0@s1", "p0@s2"]).any()
    # The near-copy is ranked first, with similarity close to 1.
    top = out[(out["player_season_key"] == "p1@s1") & (out["rank"] == 1)].iloc[0]
    assert top["similar_player_season_key"] == "c1@s1" and top["similarity"] > 0.99
    assert top["driver_1"] in sim.FEATURES
    assert out["rank"].between(1, 5).all()
