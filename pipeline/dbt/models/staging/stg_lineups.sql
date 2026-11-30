select
    {{ key('provider', 'match_id') }} as match_key,
    {{ key('provider', 'team_id') }} as team_key,
    {{ key('provider', 'player_id') }} as player_key,
    provider,
    match_id,
    team_id,
    team_name,
    ground,
    player_id,
    player_name,
    -- Anonymised providers (Metrica) have no names: fall back to the shirt number.
    coalesce(player_short_name, player_name, 'Player ' || jersey_no) as display_name,
    birth_date,
    country_name,
    jersey_no,
    is_starter,
    starting_position
from {{ source('raw', 'lineups') }}
