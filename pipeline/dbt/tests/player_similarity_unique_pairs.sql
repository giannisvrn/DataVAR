{{ config(meta={'dagster': {'ref': {'name': 'player_similarity'}}}) }}
-- Each pair appears once, ranks are 1..n without gaps, and nobody is similar to themselves.
select player_season_key, count(*) as n, count(distinct similar_player_season_key) as distinct_n,
    max(rank) as max_rank, bool_or(player_season_key = similar_player_season_key) as self_match
from {{ ref('player_similarity') }}
group by player_season_key
having count(*) != count(distinct similar_player_season_key)
    or max(rank) != count(*)
    or bool_or(player_season_key = similar_player_season_key)
