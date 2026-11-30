{{ config(meta={'dagster': {'ref': {'name': 'fct_events'}}}) }}
-- Every player in an event belongs to that match's lineup.
select e.match_key, e.player_key, count(*) as events
from {{ ref('fct_events') }} as e
left join {{ ref('stg_lineups') }} as l
    on e.match_key = l.match_key and e.player_key = l.player_key
where e.player_key is not null and l.player_key is null
group by all
