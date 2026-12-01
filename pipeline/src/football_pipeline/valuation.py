"""Action values with socceraction: VAEP and expected threat (xT).

Data: StatsBomb open data. Only StatsBomb matches are valued.

Steps:
1. Convert each StatsBomb match to SPADL actions with socceraction's StatsBomb
   converter (reading the cached open-data JSON). Cached per match in
   data/derived/spadl/ in socceraction's orientation (home team attacking left
   to right); VAEP features expect that. The output is re-oriented so the
   acting team attacks left to right, our convention.
2. VAEP: socceraction's features (the action and the 2 before it, cached per
   match as float32 in data/derived/vaep_features/) and labels
   (does the team score / concede within the next 10 actions). Two xgboost
   classifiers estimate those probabilities; socceraction's formula turns them
   into offensive, defensive and total values per action. Every match is valued
   by models that never saw it (5 folds of matches), as for our xG. Each fold
   trains on a sample of at most 500 matches to keep memory bounded.
3. xT: socceraction's 16 x 12 expected-threat grid, fitted on all matches. Only
   successful passes, crosses and dribbles get an xT value.

Output: data/derived/action_values/action_values.parquet, read by dbt as
source('derived', 'action_values').
"""

from __future__ import annotations

import logging
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from sklearn.model_selection import KFold
from xgboost import XGBClassifier

from football_pipeline.paths import data_dir, downloads_dir, raw_dir

log = logging.getLogger(__name__)

NB_PREV_ACTIONS = 3
LABEL_WINDOW = 10  # socceraction's default: goal within the next 10 actions
XGB_PARAMS: dict[str, Any] = {
    "n_estimators": 100,
    "max_depth": 3,
    "learning_rate": 0.1,
    "tree_method": "hist",
    "n_jobs": -1,
    "random_state": 42,
}


def derived_dir(name: str) -> Path:
    return data_dir() / "derived" / name


def _quiet() -> None:
    # socceraction and pandera warn about pandas internals on every call.
    warnings.filterwarnings("ignore", category=FutureWarning)
    warnings.filterwarnings("ignore", category=UserWarning)


# --------------------------------------------------------------------------- #
# SPADL conversion
# --------------------------------------------------------------------------- #


def statsbomb_matches() -> pd.DataFrame:
    """match_id and home_team_id of every loaded StatsBomb match."""
    files = sorted(raw_dir("statsbomb", "matches").glob("*.parquet"))
    if not files:
        return pd.DataFrame(columns=["match_id", "home_team_id"])
    cols = ["match_id", "home_team_id"]
    return pd.concat([pq.read_table(f, columns=cols).to_pandas() for f in files], ignore_index=True)


def spadl_file(match_id: str) -> Path:
    return derived_dir("spadl") / f"match_id={match_id}.parquet"


def convert_match(match_id: str, home_team_id: str, root: Path) -> pd.DataFrame:
    """SPADL actions for one match, home team attacking left to right."""
    _quiet()
    import socceraction.spadl as spadl
    from socceraction.data.statsbomb import StatsBombLoader
    from socceraction.spadl import statsbomb as sb_spadl

    loader = StatsBombLoader(getter="local", root=str(root))
    events = loader.events(int(match_id))
    actions = sb_spadl.convert_to_actions(events, home_team_id=int(home_team_id))
    return spadl.add_names(actions)


def _convert_and_cache(match_id: str, home_team_id: str, root: str) -> int:
    actions = convert_match(match_id, home_team_id, Path(root))
    path = spadl_file(match_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    actions.to_parquet(tmp, index=False)
    tmp.replace(path)
    return len(actions)


def build_spadl(*, force: bool = False, workers: int = 4) -> int:
    """Convert every loaded StatsBomb match not yet cached. Returns matches converted."""
    matches = statsbomb_matches()
    root = downloads_dir("statsbomb")
    todo = [
        (str(r.match_id), str(r.home_team_id))
        for r in matches.itertuples()
        if force or not spadl_file(str(r.match_id)).exists()
    ]
    log.info("SPADL: %d matches, %d to convert", len(matches), len(todo))
    if not todo:
        return 0
    if workers <= 1:
        for mid, home in todo:
            _convert_and_cache(mid, home, str(root))
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            list(pool.map(_convert_and_cache, *zip(*todo, strict=True), [str(root)] * len(todo)))
    return len(todo)


# --------------------------------------------------------------------------- #
# VAEP and xT
# --------------------------------------------------------------------------- #


def features_file(match_id: str) -> Path:
    return derived_dir("vaep_features") / f"match_id={match_id}.parquet"


def _build_features(match_id: str, home_team_id: str) -> int:
    """VAEP features and labels for one match, cached as float32 Parquet."""
    _quiet()
    import socceraction.spadl as spadl
    from socceraction.vaep import base
    from socceraction.vaep import features as fs
    from socceraction.vaep import labels as lab

    actions = pd.read_parquet(spadl_file(match_id))
    # Penalty shootouts (period 5) are not open play: leave them out, as elsewhere.
    actions = actions[actions["period_id"] < 5]
    actions = actions.sort_values(["period_id", "action_id"]).reset_index(drop=True)
    home = int(home_team_id)
    # fs.play_left_to_right edits the first game state in place, and that state
    # is the frame passed in, so give the features their own copy.
    states = fs.gamestates(actions.copy(), NB_PREV_ACTIONS)
    states = fs.play_left_to_right(states, home)
    X = pd.concat([fn(states) for fn in base.xfns_default], axis=1).astype("float32")
    y = pd.concat([lab.scores(actions, LABEL_WINDOW), lab.concedes(actions, LABEL_WINDOW)], axis=1)
    # Output and xT use our convention: the acting team attacks left to right.
    actions = spadl.play_left_to_right(actions, home)
    actions["match_id"] = match_id
    X.index = y.index = actions.index
    frame = pd.concat([actions, y.astype(bool), X.add_prefix("f__")], axis=1)
    path = features_file(match_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    frame.to_parquet(tmp, index=False)
    tmp.replace(path)
    return len(frame)


def _load(match_ids: list[str], columns: list[str] | None = None) -> pd.DataFrame:
    return pd.concat(
        [pd.read_parquet(features_file(m), columns=columns) for m in match_ids],
        ignore_index=True,
    )


def _fit(X: np.ndarray, y: np.ndarray) -> XGBClassifier | float:
    """An xgboost classifier, or the base rate when y has a single class."""
    if len(np.unique(y)) < 2:
        return float(y.mean()) if len(y) else 0.0
    model = XGBClassifier(**XGB_PARAMS)
    model.fit(X, y.astype(int))
    return model


def _proba(model: XGBClassifier | float, X: np.ndarray) -> np.ndarray:
    if isinstance(model, float):
        return np.full(len(X), model)
    return model.predict_proba(X)[:, 1]


def value_actions(
    *,
    n_splits: int = 5,
    workers: int = 4,
    max_train_matches: int = 500,
    seed: int = 42,
) -> pd.DataFrame:
    """VAEP and xT for every cached SPADL action of the loaded StatsBomb matches.

    Memory stays bounded: features live on disk per match, each fold trains on
    at most max_train_matches of its training matches (about 1M actions), and
    predictions are made a batch of matches at a time.
    """
    _quiet()
    from socceraction.vaep import formula
    from socceraction.xthreat import ExpectedThreat

    matches = statsbomb_matches()
    matches = matches[[spadl_file(str(m)).exists() for m in matches["match_id"]]]
    if matches.empty:
        return pd.DataFrame()
    ids = np.array([str(m) for m in matches["match_id"]])
    homes = [str(h) for h in matches["home_team_id"]]

    stale = [
        (m, h)
        for m, h in zip(ids, homes, strict=True)
        if not features_file(m).exists()
        or features_file(m).stat().st_mtime < spadl_file(m).stat().st_mtime
    ]
    log.info("VAEP features: %d matches, %d to build", len(ids), len(stale))
    if stale:
        if workers <= 1:
            for m, h in stale:
                _build_features(m, h)
        else:
            with ProcessPoolExecutor(max_workers=workers) as pool:
                list(pool.map(_build_features, *zip(*stale, strict=True), chunksize=8))

    feature_cols = [c for c in pq.read_schema(features_file(ids[0])).names if c.startswith("f__")]
    rng = np.random.default_rng(seed)
    p_scores: dict[str, np.ndarray] = {}
    p_concedes: dict[str, np.ndarray] = {}

    def train(train_ids: np.ndarray) -> tuple[XGBClassifier | float, XGBClassifier | float]:
        if len(train_ids) > max_train_matches:
            train_ids = rng.choice(train_ids, size=max_train_matches, replace=False)
        data = _load(list(train_ids), [*feature_cols, "scores", "concedes"])
        X = data[feature_cols].to_numpy(np.float32)
        models = (_fit(X, data["scores"].to_numpy()), _fit(X, data["concedes"].to_numpy()))
        log.info("VAEP: trained on %d actions from %d matches", len(X), len(train_ids))
        return models

    def predict(models: tuple, pred_ids: np.ndarray) -> None:
        for batch in np.array_split(pred_ids, max(1, len(pred_ids) // 100)):
            data = _load(list(batch), ["match_id", *feature_cols])
            X = data[feature_cols].to_numpy(np.float32)
            ps, pc = _proba(models[0], X), _proba(models[1], X)
            for m, idx in data.groupby("match_id").indices.items():
                p_scores[m], p_concedes[m] = ps[idx], pc[idx]

    folds = min(n_splits, len(ids))
    if folds >= 2:
        splitter = KFold(n_splits=folds, shuffle=True, random_state=seed)
        for k, (fit_idx, pred_idx) in enumerate(splitter.split(ids)):
            log.info("VAEP: fold %d/%d", k + 1, folds)
            predict(train(ids[fit_idx]), ids[pred_idx])
    else:
        predict(train(ids), ids)

    meta_cols = [
        "match_id",
        "action_id",
        "original_event_id",
        "period_id",
        "time_seconds",
        "team_id",
        "player_id",
        "type_name",
        "result_name",
        "bodypart_name",
        "start_x",
        "start_y",
        "end_x",
        "end_y",
        "type_id",
        "result_id",
        "bodypart_id",
    ]
    actions = _load(list(ids), meta_cols)
    ps = np.concatenate([p_scores[m] for m in ids])
    pc = np.concatenate([p_concedes[m] for m in ids])
    values = []
    for _, idx in actions.groupby("match_id", sort=False).indices.items():
        game = actions.iloc[idx]
        values.append(
            formula.value(
                game, pd.Series(ps[idx], index=game.index), pd.Series(pc[idx], index=game.index)
            )
        )
    vaep = pd.concat(values).loc[actions.index]

    xt_model = ExpectedThreat(l=16, w=12)
    xt_model.fit(actions)
    if np.any(xt_model.xT):
        xt = xt_model.rate(actions)
    else:
        # No goals in the data, so the grid is all zeros and xT is undefined.
        log.warning("xT: no goals in the data, xT left empty")
        xt = np.full(len(actions), np.nan)

    return pd.DataFrame(
        {
            "provider": "statsbomb",
            "match_id": actions["match_id"].astype(str),
            "action_id": actions["action_id"].astype(int),
            # Dribbles socceraction adds between two actions have no source event.
            "original_event_id": actions["original_event_id"].where(
                actions["original_event_id"].notna(), None
            ),
            "period_id": actions["period_id"].astype(int),
            "time_seconds": actions["time_seconds"].astype(float),
            "team_id": actions["team_id"].astype("Int64").astype(str),
            "player_id": actions["player_id"].astype("Int64").astype(str).replace("<NA>", None),
            "type_name": actions["type_name"],
            "result_name": actions["result_name"],
            "bodypart_name": actions["bodypart_name"],
            "start_x": actions["start_x"],
            "start_y": actions["start_y"],
            "end_x": actions["end_x"],
            "end_y": actions["end_y"],
            "p_scores": ps,
            "p_concedes": pc,
            "offensive_value": vaep["offensive_value"].to_numpy(),
            "defensive_value": vaep["defensive_value"].to_numpy(),
            "vaep_value": vaep["vaep_value"].to_numpy(),
            "xt_value": np.asarray(xt, dtype=float),
            "is_out_of_fold": folds >= 2,
        }
    )


def run(*, force_spadl: bool = False, workers: int = 4) -> dict[str, int]:
    """Convert new matches to SPADL, value every action, write the Parquet file."""
    converted = build_spadl(force=force_spadl, workers=workers)
    values = value_actions(workers=workers)
    out = derived_dir("action_values") / "action_values.parquet"
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    values.to_parquet(tmp, index=False)
    tmp.replace(out)
    return {
        "matches_converted": converted,
        "matches_valued": int(values["match_id"].nunique()) if len(values) else 0,
        "actions_valued": len(values),
    }
