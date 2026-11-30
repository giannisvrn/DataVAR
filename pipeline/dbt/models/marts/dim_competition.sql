-- One row per competition-season with at least one loaded match.
with matches as (
    select * from {{ ref('stg_matches') }}
),

loaded as (
    select
        competition_season_key,
        count(*) as matches_loaded,
        count(*) filter (where has_event_data) as matches_with_events,
        count(*) filter (where has_360) as matches_with_360,
        count(*) filter (where has_tracking) as matches_with_tracking,
        min(match_date) as first_match_date,
        max(match_date) as last_match_date
    from matches
    group by competition_season_key
)

select
    c.competition_season_key,
    c.competition_key,
    c.provider,
    c.competition_id,
    c.season_id,
    c.competition_name,
    c.season_name,
    c.competition_name || ' ' || c.season_name as label,
    c.country_name,
    c.gender,
    c.is_youth,
    c.is_international,
    l.matches_loaded,
    l.matches_with_events,
    l.matches_with_360,
    l.matches_with_tracking,
    l.first_match_date,
    l.last_match_date
from {{ ref('stg_competitions') }} as c
inner join loaded as l on c.competition_season_key = l.competition_season_key
