{#
  Season metrics shown on player profiles and ranked as percentiles.
  name: column in fct_player_season; per90: whether it is a per-90 rate
  (otherwise a share, e.g. pass completion).
#}
{% macro scouting_metrics() -%}
    {{ return([
        'non_penalty_goals_per90', 'npxg_per90', 'shots_per90', 'xa_per90', 'key_passes_per90',
        'progressive_passes_per90', 'progressive_carries_per90', 'passes_into_box_per90',
        'passes_into_final_third_per90', 'crosses_per90', 'take_ons_completed_per90',
        'tackles_interceptions_per90', 'pressures_per90', 'aerial_duels_won_per90',
        'ball_recoveries_per90', 'pass_completion_pct', 'take_on_success_pct',
        'aerial_win_pct', 'vaep_per90', 'offensive_vaep_per90', 'defensive_vaep_per90',
        'xt_added_per90',
    ]) }}
{%- endmacro %}

{% macro season_counts() -%}
    {{ return([
        'goals', 'non_penalty_goals', 'penalty_goals', 'shots', 'shots_on_target', 'assists',
        'key_passes', 'passes', 'passes_completed', 'progressive_passes',
        'passes_into_final_third', 'passes_into_box', 'crosses', 'through_balls', 'carries',
        'progressive_carries', 'carries_into_box', 'take_ons', 'take_ons_completed', 'tackles',
        'tackles_won', 'interceptions', 'clearances', 'ball_recoveries', 'pressures',
        'aerial_duels', 'aerial_duels_won', 'fouls_committed', 'tackles_interceptions',
    ]) }}
{%- endmacro %}

{% macro season_sums() -%}
    {{ return(['xg', 'npxg', 'xa', 'provider_xg', 'provider_npxg', 'provider_xa', 'vaep',
        'offensive_vaep', 'defensive_vaep', 'xt_added']) }}
{%- endmacro %}
