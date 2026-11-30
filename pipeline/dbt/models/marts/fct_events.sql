-- One row per event, in our pitch coordinates (metres, origin bottom-left, the
-- acting team attacking left to right). StatsBomb-only details from the raw
-- event (possession, play pattern, pass flags, tackles) are null for others.
with events as (
    select * from {{ ref('stg_events') }}
),

matches as (
    select match_key, pitch_length_m as l, pitch_width_m as w from {{ ref('stg_matches') }}
),

periods as (
    select match_key, period_id, offset_s from {{ ref('stg_periods') }}
),

enriched as (
    select
        e.*,
        m.l,
        m.w,
        (p.offset_s + e.timestamp_s) / 60.0 as match_minute,
        e.raw_event ->> '$.possession' as sb_possession,
        e.raw_event -> '$.play_pattern' ->> 'name' as sb_play_pattern,
        e.raw_event -> '$.pass' as sb_pass,
        e.raw_event -> '$.duel' -> 'type' ->> 'name' as sb_duel_type
    from events as e
    left join matches as m on e.match_key = m.match_key
    left join periods as p on e.match_key = p.match_key and e.period_id = p.period_id
)

select
    event_key,
    match_key,
    team_key,
    player_key,
    receiver_player_key,
    provider,
    event_index,
    event_id,
    event_type,
    generic_type,
    period_id,
    timestamp_s,
    match_minute,
    is_penalty_shootout,
    x,
    y,
    end_x,
    end_y,
    result,
    success,
    set_piece_type,
    body_part_type,
    pass_type,
    duel_type,
    goalkeeper_type,
    card_type,
    is_under_pressure,
    is_counter_attack,
    is_own_goal,
    provider_xg,
    sb_possession::integer as possession_id,
    sb_play_pattern as play_pattern,

    -- Pass details (StatsBomb raw flags).
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'cross')::boolean, false) end as is_cross,
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'through_ball')::boolean, false) end as is_through_ball,
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'switch')::boolean, false) end as is_switch,
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'cut_back')::boolean, false) end as is_cut_back,
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'shot_assist')::boolean, false)
            or coalesce((sb_pass ->> 'goal_assist')::boolean, false) end as is_key_pass,
    case when provider = 'statsbomb' and event_type = 'PASS'
        then coalesce((sb_pass ->> 'goal_assist')::boolean, false) end as is_goal_assist,

    -- kloppy also creates duels from aerials on passes and clearances; a tackle
    -- is StatsBomb's own "Tackle" duel.
    case when provider = 'statsbomb' then event_type = 'DUEL' and sb_duel_type = 'Tackle' end
        as is_tackle,

    -- Ball progression for completed passes and carries.
    event_type in ('PASS', 'CARRY') and success is not false and end_x is not null
    and coalesce(set_piece_type, '') not in ('CORNER_KICK', 'THROW_IN')
    and x >= 0.4 * l
    and (
        {{ dist_to_goal('x', 'y', 'l', 'w') }} - {{ dist_to_goal('end_x', 'end_y', 'l', 'w') }} >= 10
        or ({{ in_box('end_x', 'end_y', 'l', 'w') }} and not {{ in_box('x', 'y', 'l', 'w') }})
    ) as is_progressive,
    event_type in ('PASS', 'CARRY') and success is not false
    and x < 2 * l / 3 and end_x >= 2 * l / 3 as is_into_final_third,
    event_type in ('PASS', 'CARRY') and success is not false
    and {{ in_box('end_x', 'end_y', 'l', 'w') }}
    and not {{ in_box('x', 'y', 'l', 'w') }} as is_into_box
from enriched
