-- Ball position resampled to 5 Hz (one row per 0.2 s), to match
-- int_tracking_players_5hz. Metrica has no ball state; it counts as in play.
{% set hz = 5 %}

select
    f.match_key,
    f.period_id,
    floor(f.timestamp_s * {{ hz }})::integer as tick,
    f.ball_x as x,
    f.ball_y as y,
    coalesce(f.ball_state, 'alive') = 'alive' as is_alive
from {{ ref('stg_tracking_frames') }} as f
where f.ball_x is not null and f.ball_y is not null
qualify row_number() over (
    partition by f.match_key, f.period_id, floor(f.timestamp_s * {{ hz }})
    order by f.frame_id
) = 1
