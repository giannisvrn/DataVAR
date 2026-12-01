{{ config(meta={'dagster': {'ref': {'name': 'fct_replay_clips'}}}) }}
-- Every track in a clip has one position (or null) per sample, so the ball and
-- all players stay in step when the app animates them.
with players as (
    select clip_key, samples, unnest(from_json(payload -> '$.players', '["json"]')) as player
    from {{ ref('fct_replay_clips') }}
)

select clip_key, 'ball' as track
from {{ ref('fct_replay_clips') }}
where json_array_length(payload -> '$.ball') != samples

union all

select clip_key, player ->> '$.key' as track
from players
where json_array_length(player -> '$.xy') != samples
