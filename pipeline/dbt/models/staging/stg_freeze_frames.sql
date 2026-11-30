-- StatsBomb's 360 files occasionally repeat a player point within a frame; keep one.
with frames as (
    select distinct * from {{ source('raw', 'freeze_frames') }}
),

matches as (
    select provider, match_id, pitch_length_m, pitch_width_m
    from {{ ref('stg_matches') }}
)

select
    {{ key('f.provider', 'f.match_id') }} as match_key,
    {{ key('f.provider', 'f.team_id') }} as team_key,
    {{ key('f.provider', 'f.player_id') }} as player_key,
    f.provider,
    f.match_id,
    f.event_id,
    f.player_id,
    f.team_id,
    f.is_teammate,
    {{ x_m('f.x', 'm.pitch_length_m') }} as x,
    {{ y_m('f.y', 'm.pitch_width_m') }} as y
from frames as f
left join matches as m
    on f.provider = m.provider and f.match_id = m.match_id
