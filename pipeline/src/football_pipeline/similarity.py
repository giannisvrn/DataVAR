"""Similar players: cosine similarity on per-90 profiles, standardised within position.

Used by the dbt Python model ``player_similarity``. Only player-seasons with
900+ minutes and a known scouting position take part, and players are only
compared with others in the same scouting position. A player's other seasons
are left out of their list.

For each pair we also return the three features that contribute most to the
similarity (the largest products of the two standardised profiles), so a scout
can see why two players count as similar.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

MIN_MINUTES = 900
TOP_N = 20

FEATURES = [
    "non_penalty_goals_per90",
    "npxg_per90",
    "shots_per90",
    "xa_per90",
    "key_passes_per90",
    "progressive_passes_per90",
    "progressive_carries_per90",
    "passes_into_box_per90",
    "passes_into_final_third_per90",
    "crosses_per90",
    "take_ons_completed_per90",
    "tackles_interceptions_per90",
    "pressures_per90",
    "aerial_duels_won_per90",
    "ball_recoveries_per90",
    "pass_completion_pct",
    "offensive_vaep_per90",
    "defensive_vaep_per90",
]


def similar_players(seasons: pd.DataFrame, top_n: int = TOP_N) -> pd.DataFrame:
    """Top-n most similar player-seasons for each eligible player-season."""
    pool = seasons[
        (seasons["minutes_played"] >= MIN_MINUTES) & (seasons["scouting_position"] != "Unknown")
    ]
    rows: list[dict] = []
    for position, group in pool.groupby("scouting_position"):
        if len(group) < 2:
            continue
        X = group[FEATURES].astype(float)
        X = X.fillna(X.median())
        std = X.std(ddof=0).replace(0, 1.0)
        Z = ((X - X.mean()) / std).to_numpy()
        norms = np.linalg.norm(Z, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        U = Z / norms
        S = U @ U.T

        keys = group["player_season_key"].to_numpy()
        players = group["player_key"].to_numpy()
        for i in range(len(group)):
            sims = S[i].copy()
            sims[players == players[i]] = -np.inf  # self and the player's other seasons
            order = np.argsort(-sims)[:top_n]
            for rank, j in enumerate(order, start=1):
                if not np.isfinite(sims[j]):
                    break
                contrib = U[i] * U[j]
                top = np.argsort(-contrib)[:3]
                rows.append(
                    {
                        "player_season_key": keys[i],
                        "similar_player_season_key": keys[j],
                        "scouting_position": position,
                        "rank": rank,
                        "similarity": float(sims[j]),
                        **{f"driver_{k + 1}": FEATURES[f] for k, f in enumerate(top)},
                        **{
                            f"driver_{k + 1}_share": float(contrib[f] / sims[j]) if sims[j] else 0.0
                            for k, f in enumerate(top)
                        },
                    }
                )
    columns = [
        "player_season_key",
        "similar_player_season_key",
        "scouting_position",
        "rank",
        "similarity",
        "driver_1",
        "driver_2",
        "driver_3",
        "driver_1_share",
        "driver_2_share",
        "driver_3_share",
    ]
    return pd.DataFrame(rows, columns=columns)
