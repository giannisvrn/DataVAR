with players as (
    select * from {{ source('raw', 'tracking_players') }}
),

matches as (
    select provider, match_id, pitch_length_m, pitch_width_m
    from {{ ref('stg_matches') }}
)

select
    {{ key('t.provider', 't.match_id') }} as match_key,
    {{ key('t.provider', 't.team_id') }} as team_key,
    {{ key('t.provider', 't.player_id') }} as player_key,
    t.provider,
    t.match_id,
    t.period_id,
    t.frame_id,
    t.timestamp_s,
    -- Metres, origin bottom-left, the home team attacking left to right all match.
    {{ x_m('t.x', 'm.pitch_length_m') }} as x,
    {{ y_m('t.y', 'm.pitch_width_m') }} as y
from players as t
left join matches as m
    on t.provider = m.provider and t.match_id = m.match_id
