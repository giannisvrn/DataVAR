"""Top 20 similar player-seasons per player-season (football_pipeline.similarity)."""

from football_pipeline.similarity import similar_players


def model(dbt, session):
    dbt.config(materialized="table")
    return similar_players(dbt.ref("fct_player_season").df())
