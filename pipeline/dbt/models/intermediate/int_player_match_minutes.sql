-- One row per squad player per match: minutes played and main position.
with spells as (
    select * from {{ ref('int_player_spells') }}
),

minutes as (
    select match_key, player_key, sum(minutes) as minutes_played
    from spells
    group by match_key, player_key
),

main_position as (
    select
        match_key,
        player_key,
        arg_max(position, minutes) as position,
        arg_max(position_code, minutes) as position_code,
        arg_max(position_group, minutes) as position_group
    from spells
    where position is not null
    group by match_key, player_key
)

select
    l.match_key,
    l.team_key,
    l.player_key,
    l.provider,
    l.is_starter,
    coalesce(m.minutes_played, 0) as minutes_played,
    p.position,
    p.position_code,
    p.position_group
from {{ ref('stg_lineups') }} as l
left join minutes as m on l.match_key = m.match_key and l.player_key = m.player_key
left join main_position as p on l.match_key = p.match_key and l.player_key = p.player_key
