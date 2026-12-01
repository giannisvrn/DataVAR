-- Where a player's passes and carries start, aggregated to a 6 x 5 grid of pitch
-- zones per player-season. The app draws its pass and carry maps from this table,
-- so it shows derived numbers and never individual events.
--
-- Zones split the length into 6 bands (0 = own goal line, 5 = opponent's) and
-- the width into 5 (0 and 4 are the touchline channels). Coordinates follow the
-- acting team's attacking direction, so higher zone_x is further forward.
-- prog_dx / prog_dy are the mean vector of completed progressive actions that
-- start in the zone, in metres scaled to a 105 x 68 pitch.
{% set n_x = 6 %}
{% set n_y = 5 %}

with actions as (
    select
        e.player_key,
        m.competition_season_key,
        lower(e.event_type) as action_type,
        least(greatest(floor(e.x / (m.pitch_length_m / {{ n_x }})), 0), {{ n_x - 1 }})::integer as zone_x,
        least(greatest(floor(e.y / (m.pitch_width_m / {{ n_y }})), 0), {{ n_y - 1 }})::integer as zone_y,
        e.success is not false as is_completed,
        e.is_progressive,
        (e.end_x - e.x) * 105.0 / m.pitch_length_m as dx,
        (e.end_y - e.y) * 68.0 / m.pitch_width_m as dy
    from {{ ref('fct_events') }} as e
    inner join {{ ref('dim_match') }} as m on e.match_key = m.match_key
    where e.event_type in ('PASS', 'CARRY')
        and not e.is_penalty_shootout
        and e.player_key is not null
        and e.x is not null
        and e.y is not null
),

zones as (
    select
        player_key,
        competition_season_key,
        action_type,
        zone_x,
        zone_y,
        count(*) as actions,
        count(*) filter (where is_completed) as completed,
        count(*) filter (where is_progressive) as progressive,
        avg(dx) filter (where is_progressive) as prog_dx,
        avg(dy) filter (where is_progressive) as prog_dy
    from actions
    group by all
)

select
    {{ key('s.player_season_key', "z.action_type || ':' || z.zone_x || ':' || z.zone_y") }}
        as player_season_zone_key,
    s.player_season_key,
    z.action_type,
    z.zone_x,
    z.zone_y,
    z.actions,
    z.completed,
    z.progressive,
    z.prog_dx,
    z.prog_dy,
    z.actions / sum(z.actions) over (partition by s.player_season_key, z.action_type)
        as share_of_actions,
    z.actions * 90.0 / nullif(s.minutes_played, 0) as actions_per90
from zones as z
inner join {{ ref('fct_player_season') }} as s
    on z.player_key = s.player_key and z.competition_season_key = s.competition_season_key
