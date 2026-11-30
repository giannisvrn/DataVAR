select
    {{ key('provider', 'match_id') }} as match_key,
    provider,
    match_id,
    period_id,
    duration_s,
    -- kloppy numbers a penalty shootout as period 5.
    period_id = 5 as is_penalty_shootout,
    coalesce(
        sum(duration_s) over (
            partition by provider, match_id
            order by period_id
            rows between unbounded preceding and 1 preceding
        ),
        0
    ) as offset_s
from {{ source('raw', 'periods') }}
