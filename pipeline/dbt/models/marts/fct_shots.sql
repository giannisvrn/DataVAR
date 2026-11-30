-- One row per shot, without own goals or penalty shootouts, with our xG next
-- to the provider's.
select
    s.*,
    x.xg,
    x.xg_logistic,
    x.is_xg_out_of_fold,
    x.xg_model_version
from {{ ref('int_shots') }} as s
left join {{ ref('shot_xg') }} as x on s.shot_key = x.shot_key
