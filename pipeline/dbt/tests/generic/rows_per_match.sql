{#
  Every match in dim_match that passes `match_filter` must have between
  min_rows and max_rows rows in the tested model. A match with no rows fails
  too, which catches matches that were listed but never loaded.
#}
{% test rows_per_match(model, column_name, min_rows, max_rows, match_filter='true') %}
with counts as (
    select {{ column_name }} as match_key, count(*) as n
    from {{ model }}
    group by 1
)

select m.match_key, m.provider, coalesce(c.n, 0) as n
from {{ ref('dim_match') }} as m
left join counts as c on m.match_key = c.match_key
where ({{ match_filter }})
  and (coalesce(c.n, 0) < {{ min_rows }} or coalesce(c.n, 0) > {{ max_rows }})
{% endtest %}
