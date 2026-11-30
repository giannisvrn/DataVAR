"""Our expected-goals (xG) models, trained on StatsBomb shots.

Two models on the same features:
- logistic: logistic regression, the interpretable baseline.
- gbm: gradient-boosted trees (scikit-learn's HistGradientBoostingClassifier).
  This is the xG the platform uses.

Penalties are not modelled: they get the penalty conversion rate of the
training shots. Own goals and shootout kicks never reach this module.

Every StatsBomb shot is scored out of fold: the match is split into groups by
match_key, and each shot is scored by a model that never saw its match, so its
xG can be compared fairly with StatsBomb's. Shots from other providers are
scored by a model trained on all StatsBomb shots.

The dbt Python model ``shot_xg`` calls :func:`score_shots` on every dbt build.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.base import ClassifierMixin, clone
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import Pipeline, make_pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

MODEL_VERSION = "xg-v1"
SEED = 42

NUMERIC = [
    "distance_m",
    "log_distance",
    "angle_rad",
    # Freeze-frame context; missing when a shot has no freeze frame.
    "opponents_in_cone",
    "opponents_within_5m",
    "nearest_opponent_m",
    "keeper_dist_to_goal_m",
]
BOOLEAN = [
    "is_header",
    "is_first_time",
    "is_open_goal",
    "is_after_dribble",
    "is_under_pressure",
    "keeper_in_cone",
]
CATEGORICAL = ["shot_type", "technique", "play_pattern"]
FEATURES = NUMERIC + BOOLEAN + CATEGORICAL


def features(shots: pd.DataFrame) -> pd.DataFrame:
    """Model inputs from int_shots columns."""
    df = pd.DataFrame(index=shots.index)
    df["distance_m"] = shots["distance_m"].astype(float)
    df["log_distance"] = np.log1p(df["distance_m"])
    df["angle_rad"] = shots["angle_rad"].astype(float)
    for col in (
        "opponents_in_cone",
        "opponents_within_5m",
        "nearest_opponent_m",
        "keeper_dist_to_goal_m",
    ):
        df[col] = pd.to_numeric(shots[col], errors="coerce").astype(float)
    df["is_header"] = shots["body_part_type"].eq("HEAD").astype(float)
    for col in ("is_first_time", "is_open_goal", "is_after_dribble", "is_under_pressure"):
        df[col] = shots[col].fillna(False).astype(float)
    df["keeper_in_cone"] = shots["keeper_in_cone"].astype("float")
    for col in CATEGORICAL:
        df[col] = shots[col].fillna("unknown").astype(str)
    return df[FEATURES]


def _preprocess(scale: bool) -> ColumnTransformer:
    numeric_steps: list = [SimpleImputer(strategy="median", add_indicator=True)]
    if scale:
        numeric_steps.append(StandardScaler())
    return ColumnTransformer(
        [
            ("numeric", make_pipeline(*numeric_steps), NUMERIC),
            ("boolean", SimpleImputer(strategy="constant", fill_value=0.0), BOOLEAN),
            (
                "categorical",
                OneHotEncoder(handle_unknown="ignore", min_frequency=20, sparse_output=False),
                CATEGORICAL,
            ),
        ]
    )


def make_models() -> dict[str, Pipeline]:
    return {
        "logistic": Pipeline(
            [
                ("prep", _preprocess(scale=True)),
                ("model", LogisticRegression(C=1.0, max_iter=5000)),
            ]
        ),
        "gbm": Pipeline(
            [
                ("prep", _preprocess(scale=False)),
                (
                    "model",
                    HistGradientBoostingClassifier(
                        learning_rate=0.05,
                        max_iter=300,
                        max_leaf_nodes=15,
                        min_samples_leaf=50,
                        l2_regularization=1.0,
                        random_state=SEED,
                    ),
                ),
            ]
        ),
    }


@dataclass
class TrainedXG:
    models: dict[str, Pipeline]
    penalty_rate: float
    training_shots: int

    def predict(self, shots: pd.DataFrame) -> dict[str, np.ndarray]:
        X = features(shots)
        return {name: _proba(m, X) for name, m in self.models.items()}


def _proba(model: ClassifierMixin, X: pd.DataFrame) -> np.ndarray:
    return model.predict_proba(X)[:, 1]  # type: ignore[attr-defined]


def _is_training(shots: pd.DataFrame) -> pd.Series:
    return shots["provider"].eq("statsbomb") & ~shots["is_penalty"].fillna(False).astype(bool)


def score_shots(
    shots: pd.DataFrame, n_splits: int = 5, model_dir: Path | None = None
) -> pd.DataFrame:
    """xG for every shot in int_shots.

    Returns shot_key, xg (gbm), xg_logistic, is_xg_out_of_fold and
    xg_model_version. If model_dir is given, the final models are saved there.
    """
    shots = shots.reset_index(drop=True)
    out = pd.DataFrame(
        {
            "shot_key": shots["shot_key"],
            "xg": np.nan,
            "xg_logistic": np.nan,
            "is_xg_out_of_fold": False,
            "xg_model_version": MODEL_VERSION,
        }
    )
    train_mask = _is_training(shots)
    penalties = shots["is_penalty"].fillna(False).astype(bool)
    train = shots[train_mask]
    y = shots.loc[train_mask, "is_goal"].astype(int).to_numpy()

    pen_training = shots[penalties & shots["provider"].eq("statsbomb")]
    # Long-run penalty conversion is about 0.76; use it until there are enough penalties.
    penalty_rate = float(pen_training["is_goal"].mean()) if len(pen_training) >= 30 else 0.76
    out.loc[penalties, ["xg", "xg_logistic"]] = penalty_rate

    if len(train) == 0 or y.sum() == 0 or y.sum() == len(y):
        # Nothing to learn from: fall back to the average conversion rate.
        rate = float(y.mean()) if len(y) else 0.1
        out.loc[~penalties, ["xg", "xg_logistic"]] = rate
        return out

    trained = TrainedXG(
        models={name: m.fit(features(train), y) for name, m in make_models().items()},
        penalty_rate=penalty_rate,
        training_shots=len(train),
    )
    if model_dir is not None:
        model_dir.mkdir(parents=True, exist_ok=True)
        joblib.dump(trained, model_dir / f"{MODEL_VERSION}.joblib")

    # Shots we don't train on (other providers): the model trained on everything.
    others = ~train_mask & ~penalties
    if others.any():
        preds = trained.predict(shots[others])
        out.loc[others, "xg"] = preds["gbm"]
        out.loc[others, "xg_logistic"] = preds["logistic"]

    # Training shots: out of fold, grouped by match.
    groups = train["match_key"].to_numpy()
    folds = min(n_splits, len(np.unique(groups)))
    train_idx = np.flatnonzero(train_mask.to_numpy())
    if folds < 2:
        preds = trained.predict(train)
        out.loc[train_idx, "xg"] = preds["gbm"]
        out.loc[train_idx, "xg_logistic"] = preds["logistic"]
        return out

    X = features(train)
    for fit_idx, test_idx in GroupKFold(n_splits=folds).split(X, y, groups):
        if y[fit_idx].min() == y[fit_idx].max():
            continue  # a fold without goals can't be trained; keep the full-model score
        for name, column in (("gbm", "xg"), ("logistic", "xg_logistic")):
            model = clone(make_models()[name]).fit(X.iloc[fit_idx], y[fit_idx])
            out.loc[train_idx[test_idx], column] = _proba(model, X.iloc[test_idx])
        out.loc[train_idx[test_idx], "is_xg_out_of_fold"] = True

    # Any training shot left unscored (skipped fold) gets the full model's score.
    missing = out.loc[train_idx, "xg"].isna().to_numpy()
    if missing.any():
        preds = trained.predict(train.iloc[np.flatnonzero(missing)])
        out.loc[train_idx[missing], "xg"] = preds["gbm"]
        out.loc[train_idx[missing], "xg_logistic"] = preds["logistic"]
    return out
