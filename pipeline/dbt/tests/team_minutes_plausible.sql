{{ config(meta={'dagster': {'ref': {'name': 'int_player_match_minutes'}}}) }}
-- A team's player minutes in a match should be close to 11 x the match length:
-- at least 9 players' worth (two red cards) and at most 11 plus a little overlap.
with team_minutes as (
    select pm.match_key, pm.team_key, sum(pm.minutes_played) as minutes
    from {{ ref('int_player_match_minutes') }} as pm
    group by all
)

select t.*, m.duration_minutes
from team_minutes as t
inner join {{ ref('dim_match') }} as m on t.match_key = m.match_key
where t.minutes < 9 * m.duration_minutes or t.minutes > 11 * m.duration_minutes + 5
