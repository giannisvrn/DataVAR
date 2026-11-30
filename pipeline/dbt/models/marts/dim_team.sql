-- One row per provider team. The name is the one used in the team's latest match.
with appearances as (
    select home_team_key as team_key, provider, home_team_id as team_id,
        home_team_name as team_name, match_date, match_key, competition_season_key
    from {{ ref('stg_matches') }}
    union all
    select away_team_key, provider, away_team_id, away_team_name, match_date, match_key,
        competition_season_key
    from {{ ref('stg_matches') }}
)

select
    team_key,
    any_value(provider) as provider,
    any_value(team_id) as team_id,
    arg_max(team_name, coalesce(match_date, date '1900-01-01')) as team_name,
    count(distinct match_key) as matches_loaded,
    count(distinct competition_season_key) as competition_seasons,
    min(match_date) as first_match_date,
    max(match_date) as last_match_date
from appearances
group by team_key
