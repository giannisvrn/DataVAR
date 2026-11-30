with events as (
    select * from {{ source('raw', 'events') }}
),

matches as (
    select provider, match_id, pitch_length_m, pitch_width_m
    from {{ ref('stg_matches') }}
)

select
    {{ key('e.provider', "e.match_id || ':' || e.event_index") }} as event_key,
    {{ key('e.provider', 'e.match_id') }} as match_key,
    {{ key('e.provider', 'e.team_id') }} as team_key,
    {{ key('e.provider', 'e.player_id') }} as player_key,
    {{ key('e.provider', 'e.receiver_player_id') }} as receiver_player_key,
    {{ key('e.provider', 'e.ball_owning_team') }} as ball_owning_team_key,
    e.provider,
    e.match_id,
    e.event_index,
    e.event_id,
    -- kloppy writes provider-specific events as "GENERIC:<name>".
    case when e.event_type like 'GENERIC:%' then 'GENERIC' else e.event_type end as event_type,
    case when e.event_type like 'GENERIC:%' then substr(e.event_type, 9) end as generic_type,
    e.period_id,
    e.period_id = 5 as is_penalty_shootout,
    e.timestamp_s,
    e.end_timestamp_s,
    e.ball_state,
    -- Metres, origin bottom-left, the acting team attacking left to right.
    {{ x_m('e.coordinates_x', 'm.pitch_length_m') }} as x,
    {{ y_m('e.coordinates_y', 'm.pitch_width_m') }} as y,
    {{ x_m('e.end_coordinates_x', 'm.pitch_length_m') }} as end_x,
    {{ y_m('e.end_coordinates_y', 'm.pitch_width_m') }} as end_y,
    e.result,
    e.success,
    e.set_piece_type,
    e.body_part_type,
    e.pass_type,
    e.duel_type,
    e.goalkeeper_type,
    e.card_type,
    e.is_under_pressure,
    e.is_counter_attack,
    -- Own goals arrive as SHOT events with result OWN_GOAL, on the conceding team.
    e.event_type = 'SHOT' and e.result = 'OWN_GOAL' as is_own_goal,
    e.provider_xg,
    e.raw_event::json as raw_event
from events as e
left join matches as m
    on e.provider = m.provider and e.match_id = m.match_id
