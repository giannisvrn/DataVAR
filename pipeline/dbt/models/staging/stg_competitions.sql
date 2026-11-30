select
    {{ key('provider', 'competition_id') }} as competition_key,
    {{ key('provider', "competition_id || '/' || season_id") }} as competition_season_key,
    provider,
    competition_id,
    season_id,
    competition_name,
    season_name,
    country_name,
    gender,
    is_youth,
    is_international
from {{ source('raw', 'competitions') }}
