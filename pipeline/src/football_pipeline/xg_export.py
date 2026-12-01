"""Export the logistic xG model to JSON so the app can run it in the browser.

The logistic pipeline is: per-column median imputation (with a missing flag),
standard scaling, constant imputation for booleans, one-hot categories, then a
linear model. Every step works column by column, so the log-odds split exactly
into one term per input:

    logit = intercept + sum(numeric terms) + sum(boolean terms) + sum(category terms)

The JSON stores what each term needs (median, mean, scale, coefficient; one
value per category), a handful of shots scored by scikit-learn so the app can
check its maths, how the model scored against StatsBomb's own xG, and how
often real shots from each part of the pitch went in.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from football_pipeline.xg import BOOLEAN, CATEGORICAL, MODEL_VERSION, NUMERIC, TrainedXG, features

GRID_M = 2.5  # size of the location grid for real conversion rates


def _logistic_parts(model: Pipeline) -> tuple[ColumnTransformer, np.ndarray, float]:
    prep = model.named_steps["prep"]
    lr = model.named_steps["model"]
    return prep, lr.coef_.ravel(), float(lr.intercept_[0])


def export_logistic(trained: TrainedXG) -> dict[str, Any]:
    """The logistic model as plain numbers, one block per input column."""
    prep, coef, intercept = _logistic_parts(trained.models["logistic"])
    idx = prep.output_indices_

    # Numeric block: [imputed numeric..., missing flags...] -> scaler -> coef.
    num_pipe = prep.named_transformers_["numeric"]
    imputer: SimpleImputer = num_pipe.steps[0][1]
    scaler: StandardScaler = num_pipe.steps[1][1]
    num_coef = coef[idx["numeric"]]
    flagged = list(imputer.indicator_.features_) if imputer.indicator_ is not None else []
    numeric: dict[str, Any] = {}
    for i, name in enumerate(NUMERIC):
        entry: dict[str, Any] = {
            "median": float(imputer.statistics_[i]),
            "mean": float(scaler.mean_[i]),
            "scale": float(scaler.scale_[i]),
            "coef": float(num_coef[i]),
            "missing": None,
        }
        if i in flagged:
            j = len(NUMERIC) + flagged.index(i)
            entry["missing"] = {
                "mean": float(scaler.mean_[j]),
                "scale": float(scaler.scale_[j]),
                "coef": float(num_coef[j]),
            }
        numeric[name] = entry

    boolean = {name: float(c) for name, c in zip(BOOLEAN, coef[idx["boolean"]], strict=True)}

    # Categories: the term each value adds, worked out by encoding it.
    encoder: OneHotEncoder = prep.named_transformers_["categorical"]
    cat_coef = coef[idx["categorical"]]
    out_names = list(encoder.get_feature_names_out(CATEGORICAL))
    categorical: dict[str, Any] = {}
    for col_i, col in enumerate(CATEGORICAL):
        mine = [k for k, n in enumerate(out_names) if n.startswith(f"{col}_")]

        def term(value: str, col: str = col, mine: list[int] = mine) -> float:
            row = {c: str(encoder.categories_[k][0]) for k, c in enumerate(CATEGORICAL)}
            row[col] = value
            encoded = encoder.transform(pd.DataFrame([row]))[0]
            return float(sum(encoded[k] * cat_coef[k] for k in mine))

        values = {str(v): term(str(v)) for v in encoder.categories_[col_i]}
        categorical[col] = {"values": values, "unknown": term("__never_seen__")}

    return {
        "version": MODEL_VERSION,
        "model": "logistic",
        "training_shots": trained.training_shots,
        "exported_at": datetime.now(tz=UTC).isoformat(timespec="seconds"),
        "intercept": intercept,
        "numeric": numeric,
        "boolean": boolean,
        "categorical": categorical,
    }


def predict_export(export: dict[str, Any], row: dict[str, Any]) -> float:
    """Score one shot from the exported numbers. Mirrors app/src/lib/xg-model.ts."""
    logit = export["intercept"]
    for name, p in export["numeric"].items():
        value = row.get(name)
        missing = value is None or (isinstance(value, float) and math.isnan(value))
        x = p["median"] if value is None or missing else float(value)
        logit += p["coef"] * (x - p["mean"]) / p["scale"]
        if p["missing"]:
            m = p["missing"]
            logit += m["coef"] * ((1.0 if missing else 0.0) - m["mean"]) / m["scale"]
    for name, c in export["boolean"].items():
        value = row.get(name)
        logit += c * (0.0 if value is None or value != value else float(value))
    for name, p in export["categorical"].items():
        logit += p["values"].get(str(row.get(name)), p["unknown"])
    return 1.0 / (1.0 + math.exp(-logit))


def parity_examples(trained: TrainedXG, shots: pd.DataFrame, n: int = 12) -> list[dict[str, Any]]:
    """A spread of real shots scored by scikit-learn, for the app's parity test."""
    X = features(shots)
    sample = X.sample(n=min(n, len(X)), random_state=7) if len(X) > n else X
    probs = trained.models["logistic"].predict_proba(sample)[:, 1]
    out = []
    for (_, r), p in zip(sample.iterrows(), probs, strict=True):
        inputs = {
            k: (None if isinstance(v, float) and math.isnan(v) else v)
            for k, v in r.to_dict().items()
        }
        out.append({"inputs": inputs, "xg": float(p)})
    return out


def location_grid(shots: pd.DataFrame) -> dict[str, Any]:
    """Shots and goals per 2.5 m cell of the attacking half (non-penalty StatsBomb shots)."""
    s = shots[shots["provider"].eq("statsbomb") & ~shots["is_penalty"].fillna(False).astype(bool)]
    s = s[s["x"] >= 52.5]
    gx = ((s["x"] - 52.5) // GRID_M).astype(int)
    gy = (s["y"] // GRID_M).astype(int)
    grouped = (
        pd.DataFrame({"gx": gx, "gy": gy, "goal": s["is_goal"].astype(int)})
        .groupby(["gx", "gy"])["goal"]
        .agg(["count", "sum"])
    )
    cells = [[int(a), int(b), int(c), int(g)] for (a, b), (c, g) in grouped.iterrows()]
    return {"cell_m": GRID_M, "x0": 52.5, "cells": cells}


def evaluation(con: Any) -> dict[str, Any]:
    """Out-of-fold scores of our models next to StatsBomb's xG on the same shots."""
    row = con.execute(
        """
        select count(*),
               avg(is_goal::int),
               avg(power(xg_logistic - is_goal::int, 2)),
               avg(power(xg - is_goal::int, 2)),
               avg(power(provider_xg - is_goal::int, 2)),
               -avg(case when is_goal then ln(greatest(xg_logistic, 1e-6))
                         else ln(greatest(1 - xg_logistic, 1e-6)) end),
               -avg(case when is_goal then ln(greatest(xg, 1e-6))
                         else ln(greatest(1 - xg, 1e-6)) end),
               -avg(case when is_goal then ln(greatest(provider_xg, 1e-6))
                         else ln(greatest(1 - provider_xg, 1e-6)) end)
        from marts.fct_shots
        where is_xg_out_of_fold and not is_penalty and provider_xg is not null
        """
    ).fetchone()
    n, rate, b_log, b_gbm, b_sb, ll_log, ll_gbm, ll_sb = row
    return {
        "shots": int(n),
        "goal_rate": float(rate),
        "brier": {"logistic": float(b_log), "gbm": float(b_gbm), "statsbomb": float(b_sb)},
        "log_loss": {"logistic": float(ll_log), "gbm": float(ll_gbm), "statsbomb": float(ll_sb)},
    }


def build_app_model(warehouse: Any, model_path: Any) -> dict[str, Any]:
    """Everything the xG playground needs, in one JSON-ready dict."""
    import duckdb
    import joblib

    trained: TrainedXG = joblib.load(model_path)
    con = duckdb.connect(str(warehouse), read_only=True)
    try:
        shots = con.execute("select * from intermediate.int_shots").df()
        evaluated = evaluation(con)
    finally:
        con.close()
    training = shots[
        shots["provider"].eq("statsbomb") & ~shots["is_penalty"].fillna(False).astype(bool)
    ]
    return {
        **export_logistic(trained),
        "evaluation": evaluated,
        "location_grid": location_grid(shots),
        "examples": parity_examples(trained, training),
    }
