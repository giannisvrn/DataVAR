with frames as (
    select * from {{ source('raw', 'tracking_frames') }}
),

matches as (
    select provider, match_id, pitch_length_m, pitch_width_m
    from {{ ref('stg_matches') }}
)

select
    {{ key('t.provider', 't.match_id') }} as match_key,
    {{ key('t.provider', 't.ball_owning_team_id') }} as ball_owning_team_key,
    t.provider,
    t.match_id,
    t.period_id,
    t.frame_id,
    t.timestamp_s,
    t.ball_state,
    -- Metres, origin bottom-left, the home team attacking left to right all match.
    {{ x_m('t.ball_x', 'm.pitch_length_m') }} as ball_x,
    {{ y_m('t.ball_y', 'm.pitch_width_m') }} as ball_y,
    t.ball_z
from frames as t
left join matches as m
    on t.provider = m.provider and t.match_id = m.match_id
