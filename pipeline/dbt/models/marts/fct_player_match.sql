-- One row per player per match they played in (minutes > 0). Event stats are
-- null for matches without event data (SkillCorner, Metrica games 1 and 2).
-- Penalty shootouts are left out of every stat.
{% set per90 = [
    'goals', 'non_penalty_goals', 'shots', 'xg', 'npxg', 'xa', 'key_passes',
    'progressive_passes', 'progressive_carries', 'passes_into_box', 'tackles_interceptions',
    'vaep', 'offensive_vaep', 'defensive_vaep', 'xt_added',
] %}

with players as (
    select * from {{ ref('int_player_match_minutes') }}
    where minutes_played > 0
),

matches as (
    select * from {{ ref('dim_match') }}
),

events as (
    select * from {{ ref('fct_events') }}
    where not is_penalty_shootout and player_key is not null
),

event_stats as (
    select
        match_key,
        player_key,
        count(*) filter (where event_type = 'PASS') as passes,
        count(*) filter (where event_type = 'PASS' and success) as passes_completed,
        count(*) filter (where event_type = 'PASS' and is_progressive) as progressive_passes,
        count(*) filter (where event_type = 'PASS' and is_into_final_third) as passes_into_final_third,
        count(*) filter (where event_type = 'PASS' and is_into_box) as passes_into_box,
        count(*) filter (where is_cross) as crosses,
        count(*) filter (where is_through_ball) as through_balls,
        count(*) filter (where event_type = 'CARRY') as carries,
        count(*) filter (where event_type = 'CARRY' and is_progressive) as progressive_carries,
        count(*) filter (where event_type = 'CARRY' and is_into_box) as carries_into_box,
        count(*) filter (where event_type = 'TAKE_ON') as take_ons,
        count(*) filter (where event_type = 'TAKE_ON' and success) as take_ons_completed,
        count(*) filter (where is_tackle) as tackles,
        count(*) filter (where is_tackle and success) as tackles_won,
        count(*) filter (where event_type = 'INTERCEPTION') as interceptions,
        count(*) filter (where event_type = 'CLEARANCE') as clearances,
        count(*) filter (where event_type = 'RECOVERY') as ball_recoveries,
        count(*) filter (where event_type = 'PRESSURE') as pressures,
        count(*) filter (where duel_type = 'AERIAL') as aerial_duels,
        count(*) filter (where duel_type = 'AERIAL' and success) as aerial_duels_won,
        count(*) filter (where event_type = 'FOUL_COMMITTED') as fouls_committed
    from events
    group by match_key, player_key
),

shot_stats as (
    select
        match_key,
        player_key,
        count(*) as shots,
        count(*) filter (where is_on_target) as shots_on_target,
        count(*) filter (where is_goal) as goals,
        count(*) filter (where is_goal and is_penalty) as penalty_goals,
        count(*) filter (where is_goal and not is_penalty) as non_penalty_goals,
        sum(xg) as xg,
        sum(xg) filter (where not is_penalty) as npxg,
        sum(provider_xg) as provider_xg,
        sum(provider_xg) filter (where not is_penalty) as provider_npxg
    from {{ ref('fct_shots') }}
    group by match_key, player_key
),

-- xA: the xG of the shots a player's passes set up.
assist_stats as (
    select
        match_key,
        assister_player_key as player_key,
        count(*) as key_passes,
        count(*) filter (where is_goal) as assists,
        sum(xg) as xa,
        sum(provider_xg) as provider_xa
    from {{ ref('fct_shots') }}
    where assister_player_key is not null
    group by match_key, assister_player_key
),

-- VAEP and xT from socceraction (StatsBomb matches only).
action_stats as (
    select
        match_key,
        player_key,
        sum(vaep_value) as vaep,
        sum(offensive_value) as offensive_vaep,
        sum(defensive_value) as defensive_vaep,
        coalesce(sum(xt_value), 0) as xt_added
    from {{ ref('fct_actions_valued') }}
    where player_key is not null
    group by match_key, player_key
),

joined as (
    select
        p.match_key,
        p.player_key,
        p.team_key,
        case when p.team_key = m.home_team_key then m.away_team_key else m.home_team_key end
            as opponent_team_key,
        m.competition_season_key,
        m.match_date,
        p.provider,
        p.team_key = m.home_team_key as is_home,
        p.is_starter,
        p.minutes_played,
        p.position,
        p.position_code,
        p.position_group,
        m.has_event_data,
        {% set counts = [
            'passes', 'passes_completed', 'progressive_passes', 'passes_into_final_third',
            'passes_into_box', 'crosses', 'through_balls', 'carries', 'progressive_carries',
            'carries_into_box', 'take_ons', 'take_ons_completed', 'tackles', 'tackles_won',
            'interceptions', 'clearances', 'ball_recoveries', 'pressures', 'aerial_duels',
            'aerial_duels_won', 'fouls_committed',
        ] %}
        {% for c in counts %}
        case when m.has_event_data then coalesce(e.{{ c }}, 0) end as {{ c }},
        {% endfor %}
        {% for c in ['shots', 'shots_on_target', 'goals', 'penalty_goals', 'non_penalty_goals'] %}
        case when m.has_event_data then coalesce(s.{{ c }}, 0) end as {{ c }},
        {% endfor %}
        {% for c in ['key_passes', 'assists'] %}
        case when m.has_event_data then coalesce(a.{{ c }}, 0) end as {{ c }},
        {% endfor %}
        -- Our xG (football_pipeline.xg), and StatsBomb's where the provider has it.
        case when m.has_event_data then coalesce(s.xg, 0) end as xg,
        case when m.has_event_data then coalesce(s.npxg, 0) end as npxg,
        case when m.has_event_data then coalesce(a.xa, 0) end as xa,
        case when m.has_event_data and p.provider = 'statsbomb' then coalesce(s.provider_xg, 0) end
            as provider_xg,
        case when m.has_event_data and p.provider = 'statsbomb' then coalesce(s.provider_npxg, 0) end
            as provider_npxg,
        case when m.has_event_data and p.provider = 'statsbomb' then coalesce(a.provider_xa, 0) end
            as provider_xa,
        {% for c in ['vaep', 'offensive_vaep', 'defensive_vaep', 'xt_added'] %}
        case when m.has_event_data and p.provider = 'statsbomb' then coalesce(v.{{ c }}, 0) end
            as {{ c }},
        {% endfor %}
    from players as p
    inner join matches as m on p.match_key = m.match_key
    left join event_stats as e on p.match_key = e.match_key and p.player_key = e.player_key
    left join shot_stats as s on p.match_key = s.match_key and p.player_key = s.player_key
    left join assist_stats as a on p.match_key = a.match_key and p.player_key = a.player_key
    left join action_stats as v on p.match_key = v.match_key and p.player_key = v.player_key
)

select
    {{ key('match_key', 'player_key') }} as player_match_key,
    *,
    tackles + interceptions as tackles_interceptions,
    -- Per 90 minutes. One match is a small sample, so only for 30+ minutes.
    {% for c in per90 %}
    case when minutes_played >= 30
        then {{ 'tackles + interceptions' if c == 'tackles_interceptions' else c }} * 90.0 / minutes_played
    end as {{ c }}_per90{{ ',' if not loop.last }}
    {% endfor %}
from joined
