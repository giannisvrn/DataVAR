-- One row per player per match.
select match_key, player_key, count(*) as n
from {{ ref('int_player_match_minutes') }}
group by all
having count(*) > 1
