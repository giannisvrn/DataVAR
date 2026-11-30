-- Each on-pitch spell with its length in minutes. Spell times are relative to
-- their period, so add each period's offset to get match time. Penalty
-- shootouts don't count as minutes played.
with periods as (
    select * from {{ ref('stg_periods') }}
),

regular_time as (
    select match_key, sum(duration_s) filter (where not is_penalty_shootout) as regular_s
    from periods
    group by match_key
),

spells as (
    select
        s.*,
        ps.offset_s + s.start_s as start_match_s,
        coalesce(pe.offset_s + s.end_s, r.regular_s) as end_match_s,
        r.regular_s
    from {{ ref('stg_player_positions') }} as s
    inner join regular_time as r on s.match_key = r.match_key
    left join periods as ps
        on s.match_key = ps.match_key and s.start_period_id = ps.period_id
    left join periods as pe
        on s.match_key = pe.match_key and s.end_period_id = pe.period_id
)

select
    match_key,
    team_key,
    player_key,
    provider,
    position,
    position_code,
    position_group,
    start_period_id,
    start_s,
    end_period_id,
    end_s,
    start_match_s,
    end_match_s,
    greatest(0, least(end_match_s, regular_s) - least(start_match_s, regular_s)) / 60.0 as minutes
from spells
