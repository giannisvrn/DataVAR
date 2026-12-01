-- Physical output per player per match, from tracking (SkillCorner, Metrica).
--
-- Thresholds follow common practice: high-speed running above 5.5 m/s
-- (19.8 km/h), sprinting above 7 m/s (25.2 km/h). A sprint is an effort that
-- spends at least one second above 7 m/s. Efforts end only when speed drops
-- below 6.5 m/s, so brief dips in noisy tracking don't split one sprint into
-- several. Top speed is the fastest speed held for a full second, so a single
-- noisy sample can't set it.
--
-- SkillCorner's open data is broadcast tracking: players off camera are
-- estimated, so these numbers are approximate, especially for distance.
{% set hz = 5 %}
{% set hsr = 5.5 %}
{% set sprint = 7.0 %}
{% set sprint_exit = 6.5 %}

with samples as (
    select
        *,
        speed_ms >= {{ sprint }} as is_sprinting,
        min(speed_ms) over (
            partition by match_key, player_key, period_id order by tick
            rows between {{ hz - 1 }} preceding and current row
        ) as held_speed_ms
    from {{ ref('int_tracking_players_5hz') }}
),

efforts as (
    select
        *,
        -- Gaps-and-islands over "fast" samples (>= 6.5 m/s): each island is one effort.
        sum(case when is_fast is distinct from prev_fast then 1 else 0 end) over (
            partition by match_key, player_key, period_id order by tick
        ) as effort_id
    from (
        select *, speed_ms >= {{ sprint_exit }} as is_fast,
            lag(speed_ms >= {{ sprint_exit }}) over (
                partition by match_key, player_key, period_id order by tick
            ) as prev_fast
        from samples
    )
),

sprints as (
    select match_key, player_key, count(*) as sprints
    from (
        select match_key, player_key, period_id, effort_id,
               count(*) filter (where is_sprinting) as ticks_at_sprint_speed
        from efforts
        where is_fast
        group by all
    )
    where ticks_at_sprint_speed >= {{ hz }}
    group by all
),

totals as (
    select
        match_key,
        player_key,
        any_value(provider) as provider,
        any_value(team_key) as team_key,
        count(*) / {{ hz }}.0 / 60 as minutes_tracked,
        sum(step_m) as distance_m,
        sum(step_m) filter (where speed_ms >= {{ hsr }}) as hsr_distance_m,
        sum(step_m) filter (where speed_ms >= {{ sprint }}) as sprint_distance_m,
        max(held_speed_ms) as top_speed_ms
    from samples
    group by all
)

select
    {{ key('t.player_key', "'@' || t.match_key") }} as player_match_key,
    t.match_key,
    t.player_key,
    t.team_key,
    t.provider,
    t.minutes_tracked,
    t.distance_m,
    coalesce(t.hsr_distance_m, 0) as hsr_distance_m,
    coalesce(t.sprint_distance_m, 0) as sprint_distance_m,
    coalesce(s.sprints, 0) as sprints,
    t.top_speed_ms,
    t.top_speed_ms * 3.6 as top_speed_kmh,
    -- Per 90 only from at least 10 tracked minutes; a substitute's last 30
    -- seconds scaled to 90 minutes would mean nothing.
    case when t.minutes_tracked >= 10 then t.distance_m * 90 / t.minutes_tracked end
        as distance_per90_m
from totals as t
left join sprints as s on t.match_key = s.match_key and t.player_key = s.player_key
