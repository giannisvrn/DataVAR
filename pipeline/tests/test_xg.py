from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest

from football_pipeline import xg


def _shots(n: int = 2000, matches: int = 60, seed: int = 0) -> pd.DataFrame:
    """Synthetic shots where closer, more central shots go in more often."""
    rng = np.random.default_rng(seed)
    distance = rng.uniform(3, 35, n)
    angle = np.clip(rng.normal(0.9, 0.3, n) * 8 / distance, 0.05, 2.5)
    p = 1 / (1 + np.exp(-(1.0 - 0.15 * distance + 1.2 * angle)))
    return pd.DataFrame(
        {
            "shot_key": [f"statsbomb:m:{i}" for i in range(n)],
            "match_key": [f"statsbomb:{i % matches}" for i in range(n)],
            "provider": "statsbomb",
            "is_goal": rng.random(n) < p,
            "is_penalty": False,
            "distance_m": distance,
            "angle_rad": angle,
            "body_part_type": rng.choice(["RIGHT_FOOT", "LEFT_FOOT", "HEAD"], n),
            "is_first_time": rng.random(n) < 0.3,
            "is_open_goal": False,
            "is_after_dribble": False,
            "is_under_pressure": rng.random(n) < 0.4,
            "opponents_in_cone": rng.integers(0, 4, n).astype(float),
            "opponents_within_5m": rng.integers(0, 3, n).astype(float),
            "nearest_opponent_m": rng.uniform(0.5, 8, n),
            "keeper_dist_to_goal_m": rng.uniform(0, 6, n),
            "keeper_in_cone": rng.random(n) < 0.9,
            "shot_type": "Open Play",
            "technique": "Normal",
            "play_pattern": "Regular Play",
        }
    )


def test_learns_distance_and_scores_out_of_fold(tmp_path: Path) -> None:
    shots = _shots()
    out = xg.score_shots(shots, model_dir=tmp_path)
    assert out["shot_key"].tolist() == shots["shot_key"].tolist()
    assert out["is_xg_out_of_fold"].all()
    assert out["xg"].between(0, 1).all() and out["xg_logistic"].between(0, 1).all()
    close = shots["distance_m"] < 10
    assert out.loc[close, "xg"].mean() > 2 * out.loc[~close, "xg"].mean()
    # Calibrated overall: total xG close to total goals.
    assert out["xg"].sum() == pytest.approx(shots["is_goal"].sum(), rel=0.15)
    saved = joblib.load(tmp_path / f"{xg.MODEL_VERSION}.joblib")
    assert saved.training_shots == len(shots)


def test_penalties_and_other_providers() -> None:
    shots = _shots(n=600, matches=30)
    shots.loc[:9, "is_penalty"] = True
    shots.loc[:9, "is_goal"] = [True] * 8 + [False] * 2
    shots.loc[10:19, "provider"] = "metrica"
    # No freeze frame or StatsBomb details, as for Metrica (nullable columns from DuckDB).
    shots["keeper_in_cone"] = shots["keeper_in_cone"].astype(object)
    shots.loc[10:19, ["opponents_in_cone", "keeper_in_cone", "technique"]] = None
    out = xg.score_shots(shots)
    # Under 30 penalties: the long-run rate.
    assert (out.loc[:9, "xg"] == 0.76).all()
    others = out.loc[10:19]
    assert others["xg"].notna().all()
    assert not others["is_xg_out_of_fold"].any()


def test_tiny_samples_still_get_scores() -> None:
    one_match = _shots(n=40, matches=1)
    out = xg.score_shots(one_match)
    assert out["xg"].notna().all()
    no_goals = _shots(n=40, matches=4).assign(is_goal=False)
    out = xg.score_shots(no_goals)
    assert (out["xg"] == 0).all()
