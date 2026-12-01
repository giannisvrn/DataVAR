-- One row per SPADL action (StatsBomb matches) with its VAEP and xT values,
-- in our pitch coordinates (metres, origin bottom-left, the acting team
-- attacking left to right). Penalty shootouts are excluded.
with actions as (
    select
        * replace (nullif(original_event_id, 'None') as original_event_id)
    from {{ source('derived', 'action_values') }}
),

-- kloppy can split one StatsBomb event in two; link the action to the first.
events as (
    select match_key, event_id, arg_min(event_key, event_index) as event_key
    from {{ ref('fct_events') }}
    where provider = 'statsbomb'
    group by match_key, event_id
),

periods as (
    select match_key, period_id, offset_s from {{ ref('stg_periods') }}
)

select
    {{ key('a.provider', "a.match_id || ':' || a.action_id") }} as action_key,
    {{ key('a.provider', 'a.match_id') }} as match_key,
    {{ key('a.provider', 'a.team_id') }} as team_key,
    {{ key('a.provider', 'a.player_id') }} as player_key,
    e.event_key,
    -- SPADL adds a dribble when the ball moves between two consecutive actions;
    -- those have no StatsBomb event behind them.
    a.original_event_id is null as is_synthetic,
    a.provider,
    a.action_id,
    a.period_id,
    a.time_seconds,
    (p.offset_s + a.time_seconds) / 60.0 as match_minute,
    a.type_name as action_type,
    a.result_name as result,
    a.bodypart_name as body_part,
    a.start_x,
    a.start_y,
    a.end_x,
    a.end_y,
    a.p_scores,
    a.p_concedes,
    a.offensive_value,
    a.defensive_value,
    a.vaep_value,
    a.xt_value,
    a.is_out_of_fold as is_vaep_out_of_fold
from actions as a
left join events as e
    on {{ key('a.provider', 'a.match_id') }} = e.match_key and a.original_event_id = e.event_id
left join periods as p
    on {{ key('a.provider', 'a.match_id') }} = p.match_key and a.period_id = p.period_id
