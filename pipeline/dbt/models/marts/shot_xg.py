"""Our xG for every shot: trains the models in football_pipeline.xg and scores
each shot (StatsBomb shots out of fold, grouped by match)."""

from football_pipeline.paths import data_dir
from football_pipeline.xg import score_shots


def model(dbt, session):
    dbt.config(materialized="table")
    shots = dbt.ref("int_shots").df()
    return score_shots(shots, model_dir=data_dir() / "models")
