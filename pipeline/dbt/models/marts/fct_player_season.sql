-- One row per player per competition-season with event data: totals, per-90
-- rates and, for players with 900+ minutes in a percentile pool, percentiles
-- within their scouting position.
{% set min_minutes = 900 %}

with matches as (
    select pm.*, coalesce(sp.scouting_position, 'Unknown') as scouting_position
    from {{ ref('fct_player_match') }} as pm
    left join {{ ref('scouting_positions') }} as sp on pm.position_code = sp.position_code
    where pm.has_event_data
),

-- Main team and position: where the player spent most minutes that season.
main as (
    select
        player_key,
        competition_season_key,
        arg_max(team_key, minutes) as team_key,
        arg_max(scouting_position, minutes) filter (where scouting_position != 'Unknown')
            as scouting_position
    from (
        select player_key, competition_season_key, team_key, scouting_position,
            sum(minutes_played) as minutes
        from matches
        group by all
    )
    group by player_key, competition_season_key
),

totals as (
    select
        player_key,
        competition_season_key,
        any_value(provider) as provider,
        count(*) as matches_played,
        count(*) filter (where is_starter) as matches_started,
        sum(minutes_played) as minutes_played,
        count(distinct team_key) as teams,
        {% for c in season_counts() %}
        sum({{ c }}) as {{ c }},
        {% endfor %}
        {% for c in season_sums() %}
        sum({{ c }}) as {{ c }}{{ ',' if not loop.last }}
        {% endfor %}
    from matches
    group by player_key, competition_season_key
),

season as (
    select
        {{ key('t.player_key', "'@' || t.competition_season_key") }} as player_season_key,
        t.*,
        m.team_key,
        coalesce(m.scouting_position, 'Unknown') as scouting_position,
        pp.percentile_pool,
        pp.percentile_pool is not null and t.minutes_played >= {{ min_minutes }}
            as is_percentile_eligible,
        {% for c in ['non_penalty_goals', 'npxg', 'shots', 'xa', 'key_passes',
            'progressive_passes', 'progressive_carries', 'passes_into_box',
            'passes_into_final_third', 'crosses', 'take_ons_completed',
            'tackles_interceptions', 'pressures', 'aerial_duels_won', 'ball_recoveries',
            'vaep', 'offensive_vaep', 'defensive_vaep', 'xt_added', 'goals', 'xg'] %}
        {{ c }} * 90.0 / nullif(t.minutes_played, 0) as {{ c }}_per90,
        {% endfor %}
        100.0 * passes_completed / nullif(passes, 0) as pass_completion_pct,
        100.0 * take_ons_completed / nullif(take_ons, 0) as take_on_success_pct,
        100.0 * aerial_duels_won / nullif(aerial_duels, 0) as aerial_win_pct
    from totals as t
    inner join main as m
        on t.player_key = m.player_key and t.competition_season_key = m.competition_season_key
    left join {{ ref('percentile_pools') }} as pp
        on t.competition_season_key = pp.competition_season_key
),

percentiles as (
    select
        player_season_key,
        count(*) over (partition by percentile_pool, scouting_position) as percentile_peers,
        {% for c in scouting_metrics() %}
        round(100 * percent_rank() over (
            partition by percentile_pool, scouting_position order by {{ c }}
        ), 1) as {{ c }}_pct{{ ',' if not loop.last }}
        {% endfor %}
    from season
    where is_percentile_eligible and scouting_position != 'Unknown'
)

select s.*, p.* exclude (player_season_key)
from season as s
left join percentiles as p on s.player_season_key = p.player_season_key
