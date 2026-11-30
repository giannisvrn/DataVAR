with periods as (
    select
        match_key,
        sum(duration_s) filter (where not is_penalty_shootout) / 60.0 as duration_minutes,
        max(period_id) filter (where not is_penalty_shootout) > 2 as went_to_extra_time,
        bool_or(is_penalty_shootout) as had_penalty_shootout
    from {{ ref('stg_periods') }}
    group by match_key
)

select
    m.match_key,
    m.competition_season_key,
    m.home_team_key,
    m.away_team_key,
    m.provider,
    m.match_id,
    m.match_date,
    m.kick_off,
    m.home_team_name,
    m.away_team_name,
    m.home_score,
    m.away_score,
    case
        when m.home_score is null or m.away_score is null
            then m.home_team_name || ' v ' || m.away_team_name
        else m.home_team_name || ' ' || m.home_score || '-' || m.away_score || ' ' || m.away_team_name
    end as label,
    m.competition_stage,
    m.stadium_name,
    m.referee_name,
    p.duration_minutes,
    coalesce(p.went_to_extra_time, false) as went_to_extra_time,
    coalesce(p.had_penalty_shootout, false) as had_penalty_shootout,
    m.has_event_data,
    m.has_360,
    m.has_tracking,
    m.pitch_length_m,
    m.pitch_width_m,
    m.is_pitch_size_assumed
from {{ ref('stg_matches') }} as m
left join periods as p on m.match_key = p.match_key
