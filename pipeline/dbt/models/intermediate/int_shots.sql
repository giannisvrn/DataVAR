-- One row per shot with the features our xG model uses, excluding own goals
-- and penalty shootouts. fct_shots adds the xG scores.
with shots as (
    select * from {{ ref('fct_events') }}
    where event_type = 'SHOT' and not is_own_goal and not is_penalty_shootout
),

raw as (
    select
        event_key,
        raw_event -> '$.shot' as sb_shot
    from {{ ref('stg_events') }}
    where event_type = 'SHOT' and provider = 'statsbomb'
),

-- StatsBomb links each shot to the pass that set it up.
key_passes as (
    select match_key, event_id, event_key, player_key
    from {{ ref('stg_events') }}
    where event_type = 'PASS'
),

matches as (
    select match_key, pitch_length_m as l, pitch_width_m as w from {{ ref('stg_matches') }}
)

select
    s.event_key as shot_key,
    s.match_key,
    s.team_key,
    s.player_key,
    s.provider,
    s.period_id,
    s.match_minute,
    s.x,
    s.y,
    {{ dist_to_goal('s.x', 's.y', 'm.l', 'm.w') }} as distance_m,
    -- Angle the goal mouth subtends from the shot location, in radians.
    abs(
        atan2(m.w / 2 + 3.66 - s.y, m.l - s.x) - atan2(m.w / 2 - 3.66 - s.y, m.l - s.x)
    ) as angle_rad,
    s.body_part_type,
    coalesce(
        r.sb_shot -> 'type' ->> 'name',
        case s.set_piece_type
            when 'PENALTY' then 'Penalty'
            when 'FREE_KICK' then 'Free Kick'
            when 'CORNER_KICK' then 'Corner'
            else 'Open Play'
        end
    ) as shot_type,
    coalesce(s.set_piece_type = 'PENALTY', false) as is_penalty,
    r.sb_shot -> 'technique' ->> 'name' as technique,
    coalesce((r.sb_shot ->> 'first_time')::boolean, false) as is_first_time,
    coalesce((r.sb_shot ->> 'open_goal')::boolean, false) as is_open_goal,
    coalesce((r.sb_shot ->> 'follows_dribble')::boolean, false) as is_after_dribble,
    s.play_pattern,
    coalesce(s.is_under_pressure, false) as is_under_pressure,
    s.result,
    s.result = 'GOAL' as is_goal,
    s.result in ('GOAL', 'SAVED') as is_on_target,
    s.provider_xg,
    kp.event_key as key_pass_key,
    kp.player_key as assister_player_key,
    ff.event_key is not null as has_freeze_frame,
    ff.opponents_in_cone,
    ff.opponents_within_5m,
    ff.nearest_opponent_m,
    ff.keeper_dist_to_goal_m,
    ff.keeper_in_cone
from shots as s
inner join matches as m on s.match_key = m.match_key
left join raw as r on s.event_key = r.event_key
left join key_passes as kp
    on s.match_key = kp.match_key and r.sb_shot ->> 'key_pass_id' = kp.event_id
left join {{ ref('int_shot_freeze_frames') }} as ff on s.event_key = ff.event_key
