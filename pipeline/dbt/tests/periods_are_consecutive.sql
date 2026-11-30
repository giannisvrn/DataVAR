-- Each match has periods 1..n with n between 2 and 5, and every period has a
-- positive duration.
select match_key, count(*) as periods, min(period_id) as first_period,
    max(period_id) as last_period, min(duration_s) as shortest_s
from {{ ref('stg_periods') }}
group by match_key
having min(period_id) != 1
    or max(period_id) != count(*)
    or count(*) not between 2 and 5
    or min(duration_s) <= 0
