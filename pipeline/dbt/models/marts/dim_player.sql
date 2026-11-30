-- One row per provider player. Names and team come from the latest match; the
-- position is the one they played most minutes in.
with player_matches as (
    select
        pm.*,
        l.player_id,
        l.player_name,
        l.display_name,
        l.birth_date,
        l.country_name,
        m.match_date
    from {{ ref('int_player_match_minutes') }} as pm
    inner join {{ ref('stg_lineups') }} as l
        on pm.match_key = l.match_key and pm.player_key = l.player_key
    inner join {{ ref('stg_matches') }} as m on pm.match_key = m.match_key
),

positions as (
    select
        player_key,
        arg_max(position, minutes) as primary_position,
        arg_max(position_code, minutes) as primary_position_code,
        arg_max(position_group, minutes) as primary_position_group
    from (
        select player_key, position, position_code, position_group, sum(minutes_played) as minutes
        from player_matches
        where position is not null
        group by all
    )
    group by player_key
),

latest as (
    select
        player_key,
        arg_max(team_key, coalesce(match_date, date '1900-01-01')) as latest_team_key,
        arg_max(display_name, coalesce(match_date, date '1900-01-01')) as display_name,
        arg_max(player_name, coalesce(match_date, date '1900-01-01')) as player_name
    from player_matches
    group by player_key
),

totals as (
    select
        player_key,
        any_value(provider) as provider,
        any_value(player_id) as player_id,
        max(birth_date) as birth_date,
        max(country_name) as country_name,
        count(*) as matches_in_squad,
        count(*) filter (where minutes_played > 0) as matches_played,
        count(*) filter (where is_starter) as matches_started,
        sum(minutes_played) as minutes_played,
        min(match_date) as first_match_date,
        max(match_date) as last_match_date
    from player_matches
    group by player_key
)

select
    t.player_key,
    t.provider,
    t.player_id,
    l.display_name,
    l.player_name,
    t.birth_date,
    t.country_name,
    p.primary_position,
    p.primary_position_code,
    p.primary_position_group,
    l.latest_team_key,
    t.matches_in_squad,
    t.matches_played,
    t.matches_started,
    t.minutes_played,
    t.first_match_date,
    t.last_match_date
from totals as t
inner join latest as l on t.player_key = l.player_key
left join positions as p on t.player_key = p.player_key
