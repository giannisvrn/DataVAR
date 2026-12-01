-- Player positions resampled to 5 Hz (one row per player per 0.2 s), with the
-- step since the previous sample and a smoothed speed. SkillCorner tracks at
-- 10 fps and Metrica at 25 fps; a common rate makes their speeds comparable and
-- keeps the table small.
--
-- speed_ms is the mean of the step speeds over three samples (0.6 s), which
-- damps the jitter in broadcast tracking. Steps faster than 10 m/s (36 km/h,
-- about the fastest sprints recorded in football) are tracking glitches and
-- don't count.
{% set hz = 5 %}
{% set max_speed = 10.0 %}

with sampled as (
    select
        match_key, team_key, player_key, provider, period_id,
        floor(timestamp_s * {{ hz }})::integer as tick,
        x, y
    from {{ ref('stg_tracking_players') }}
    where x is not null and y is not null
    qualify row_number() over (
        partition by match_key, player_key, period_id, floor(timestamp_s * {{ hz }})
        order by frame_id
    ) = 1
),

steps as (
    select
        *,
        tick - lag(tick) over w as gap_ticks,
        sqrt(power(x - lag(x) over w, 2) + power(y - lag(y) over w, 2)) as raw_step_m
    from sampled
    window w as (partition by match_key, player_key, period_id order by tick)
),

valid as (
    select
        *,
        -- A step counts only between consecutive samples and below the speed cap.
        case
            when gap_ticks = 1 and raw_step_m * {{ hz }} <= {{ max_speed }} then raw_step_m
        end as step_m
    from steps
)

select
    match_key, team_key, player_key, provider, period_id, tick,
    tick / {{ hz }}.0 as t_s,
    x, y, step_m,
    avg(step_m * {{ hz }}) over (
        partition by match_key, player_key, period_id order by tick
        rows between 1 preceding and 1 following
    ) as speed_ms
from valid
