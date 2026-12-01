-- Key moments for replay clips: the ball entering a penalty box during play.
-- Tracking is oriented so the home team attacks towards x = pitch length in
-- both halves, so an entry into the right-hand box is a home attack.
--
-- At most one moment per 90 seconds, then up to 8 per match spread evenly
-- over the match, so the clips cover both halves rather than one spell.
{% set hz = 5 %}
{% set per_match = 8 %}

with ball as (
    select
        b.*,
        m.pitch_length_m as l,
        m.pitch_width_m as w,
        abs(b.y - m.pitch_width_m / 2) <= 20.16
        and (b.x >= m.pitch_length_m - 16.5 or b.x <= 16.5) as in_box
    from {{ ref('int_tracking_ball_5hz') }} as b
    inner join {{ ref('dim_match') }} as m on b.match_key = m.match_key
    where b.is_alive
),

entries as (
    select match_key, period_id, tick, case when x >= l / 2 then 'home' else 'away' end as attacking
    from (
        select
            *,
            lag(in_box) over (partition by match_key, period_id order by tick) as prev_in_box,
            lag(tick) over (partition by match_key, period_id order by tick) as prev_tick
        from ball
    )
    -- An entry: in the box now, outside it on the previous consecutive sample.
    where in_box and not prev_in_box and tick - prev_tick = 1
),

spaced as (
    select *
    from entries
    qualify row_number() over (
        partition by match_key, period_id, floor(tick / (90 * {{ hz }}))
        order by tick
    ) = 1
),

numbered as (
    select
        *,
        row_number() over (partition by match_key order by period_id, tick) as n,
        count(*) over (partition by match_key) as total
    from spaced
)

select
    match_key,
    row_number() over (partition by match_key order by period_id, tick)::integer as clip_no,
    period_id,
    tick as entry_tick,
    tick / {{ hz }}.0 as entry_s,
    attacking
from numbered
where (n - 1) % greatest(1, ceil(total / {{ per_match }}.0)::integer) = 0
qualify row_number() over (partition by match_key order by period_id, tick) <= {{ per_match }}
