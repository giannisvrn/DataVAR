-- Defensive context for each shot from its freeze frame: opponents between the
-- ball and the goal, the nearest opponent, and where the goalkeeper is. The
-- keeper is taken to be the opponent closest to the goal centre, because
-- freeze frames don't always name players.
with shots as (
    select e.event_key, e.match_key, e.event_id, e.x, e.y, m.pitch_length_m as l, m.pitch_width_m as w
    from {{ ref('stg_events') }} as e
    inner join {{ ref('stg_matches') }} as m on e.match_key = m.match_key
    where e.event_type = 'SHOT' and not e.is_own_goal
),

opponents as (
    select
        s.event_key,
        s.x as sx,
        s.y as sy,
        s.l,
        s.w,
        f.x,
        f.y,
        sqrt(power(f.x - s.x, 2) + power(f.y - s.y, 2)) as dist_to_shooter,
        {{ dist_to_goal('f.x', 'f.y', 's.l', 's.w') }} as dist_to_goal
    from shots as s
    inner join {{ ref('stg_freeze_frames') }} as f
        on s.match_key = f.match_key and s.event_id = f.event_id
    where f.is_teammate = false
),

flagged as (
    select
        *,
        -- Inside the triangle shooter / left post / right post (same-side sign test).
        (
            ((l - sx) * (y - sy) - (w / 2 - 3.66 - sy) * (x - sx))
            * ((l - sx) * (y - sy) - (w / 2 + 3.66 - sy) * (x - sx)) <= 0
            and x between sx and l
        ) as in_cone
    from opponents
)

select
    event_key,
    count(*) filter (where in_cone) as opponents_in_cone,
    count(*) filter (where dist_to_shooter <= 5) as opponents_within_5m,
    min(dist_to_shooter) as nearest_opponent_m,
    arg_min(dist_to_goal, dist_to_goal) as keeper_dist_to_goal_m,
    arg_min(in_cone, dist_to_goal) as keeper_in_cone
from flagged
group by event_key
