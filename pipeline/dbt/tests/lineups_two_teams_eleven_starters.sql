{{ config(meta={'dagster': {'ref': {'name': 'stg_lineups'}}}) }}
-- Every match has exactly two teams in its lineups, each with 11 starters.
with teams as (
    select match_key, team_key, count(*) filter (where is_starter) as starters
    from {{ ref('stg_lineups') }}
    group by all
)

select m.match_key, count(t.team_key) as teams, min(t.starters) as min_starters,
    max(t.starters) as max_starters
from {{ ref('dim_match') }} as m
left join teams as t on m.match_key = t.match_key
group by m.match_key
having count(t.team_key) != 2 or min(t.starters) != 11 or max(t.starters) != 11
