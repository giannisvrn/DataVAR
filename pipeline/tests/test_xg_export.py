import json
import math

import numpy as np
import pandas as pd
import pytest
from test_xg import _shots

from football_pipeline import xg, xg_export


def _trained(shots: pd.DataFrame) -> xg.TrainedXG:
    y = shots["is_goal"].astype(int).to_numpy()
    models = {name: m.fit(xg.features(shots), y) for name, m in xg.make_models().items()}
    return xg.TrainedXG(models=models, penalty_rate=0.76, training_shots=len(shots))


def _varied_shots() -> pd.DataFrame:
    """Synthetic shots with every kind of input the export has to handle."""
    shots = _shots(n=3000, seed=3)
    rng = np.random.default_rng(11)
    n = len(shots)
    # Missing freeze frames, so the numeric columns get missing flags.
    no_frame = rng.random(n) < 0.08
    for col in (
        "opponents_in_cone",
        "opponents_within_5m",
        "nearest_opponent_m",
        "keeper_dist_to_goal_m",
    ):
        shots.loc[no_frame, col] = np.nan
    shots["keeper_in_cone"] = shots["keeper_in_cone"].astype(float)
    shots.loc[no_frame, "keeper_in_cone"] = np.nan
    # Common and rare categories; the rare ones fall under min_frequency.
    shots["technique"] = rng.choice(
        ["Normal", "Volley", "Half Volley", "Lob", "Backheel"], n, p=[0.7, 0.12, 0.15, 0.02, 0.01]
    )
    shots["play_pattern"] = rng.choice(["Regular Play", "From Corner", "From Counter"], n)
    shots["shot_type"] = rng.choice(["Open Play", "Free Kick"], n, p=[0.93, 0.07])
    return shots


def test_exported_model_matches_sklearn_exactly() -> None:
    shots = _varied_shots()
    trained = _trained(shots)
    export = json.loads(json.dumps(xg_export.export_logistic(trained)))  # must survive JSON

    X = xg.features(shots)
    expected = trained.models["logistic"].predict_proba(X)[:, 1]
    rows = [
        {k: (None if isinstance(v, float) and math.isnan(v) else v) for k, v in r.items()}
        for r in X.to_dict(orient="records")
    ]
    got = np.array([xg_export.predict_export(export, r) for r in rows])
    assert np.max(np.abs(got - expected)) < 1e-9

    # Missing freeze-frame columns carry a flag term.
    assert export["numeric"]["nearest_opponent_m"]["missing"] is not None
    # A category the model never saw falls back to the "unknown" term.
    unseen = {**rows[0], "technique": "Scorpion Kick"}
    as_df = pd.DataFrame([{**X.iloc[0].to_dict(), "technique": "Scorpion Kick"}])
    assert xg_export.predict_export(export, unseen) == pytest.approx(
        float(trained.models["logistic"].predict_proba(as_df)[0, 1]), abs=1e-9
    )


def test_parity_examples_and_location_grid() -> None:
    shots = _varied_shots()
    shots["x"] = 105 - shots["distance_m"].clip(upper=50)
    shots["y"] = 34.0
    trained = _trained(shots)
    export = xg_export.export_logistic(trained)

    examples = xg_export.parity_examples(trained, shots, n=10)
    assert len(examples) == 10
    for ex in examples:
        assert xg_export.predict_export(export, ex["inputs"]) == pytest.approx(ex["xg"], abs=1e-9)

    grid = xg_export.location_grid(shots)
    assert sum(c[2] for c in grid["cells"]) == int((shots["x"] >= 52.5).sum())
    assert sum(c[3] for c in grid["cells"]) == int(shots.loc[shots["x"] >= 52.5, "is_goal"].sum())
