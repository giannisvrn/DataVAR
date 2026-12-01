{{ config(meta={'dagster': {'ref': {'name': 'fct_player_season_zones'}}}) }}
-- The zone grid must account for a player-season's passes and carries. Events
-- without coordinates can't be placed in a zone, so allow 1% to go missing,
-- but never more actions in the zones than in the season totals.
with zones as (
    select
        player_season_key,
        sum(actions) filter (where action_type = 'pass') as zone_passes,
        sum(actions) filter (where action_type = 'carry') as zone_carries,
        sum(progressive) filter (where action_type = 'pass') as zone_prog_passes,
        sum(progressive) filter (where action_type = 'carry') as zone_prog_carries
    from {{ ref('fct_player_season_zones') }}
    group by player_season_key
)

select s.player_season_key, s.passes, z.zone_passes, s.carries, z.zone_carries,
    s.progressive_passes, z.zone_prog_passes, s.progressive_carries, z.zone_prog_carries
from {{ ref('fct_player_season') }} as s
inner join zones as z on s.player_season_key = z.player_season_key
where coalesce(z.zone_passes, 0) > s.passes
    or coalesce(z.zone_carries, 0) > s.carries
    or coalesce(z.zone_passes, 0) < 0.99 * s.passes
    or coalesce(z.zone_carries, 0) < 0.99 * s.carries
    or coalesce(z.zone_prog_passes, 0) != s.progressive_passes
    or coalesce(z.zone_prog_carries, 0) != s.progressive_carries
