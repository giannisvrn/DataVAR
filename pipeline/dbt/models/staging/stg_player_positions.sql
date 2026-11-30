select
    {{ key('provider', 'match_id') }} as match_key,
    {{ key('provider', 'team_id') }} as team_key,
    {{ key('provider', 'player_id') }} as player_key,
    provider,
    match_id,
    team_id,
    player_id,
    position,
    position_code,
    position_group,
    start_period_id,
    start_s,
    end_period_id,
    end_s
from {{ source('raw', 'player_positions') }}
