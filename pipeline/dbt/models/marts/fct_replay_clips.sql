-- One row per replay clip: 10 seconds before a key moment (int_replay_moments)
-- to 5 seconds after, at 5 Hz. The ball and every player share one time grid,
-- packed as JSON so the app can animate a clip from a single row. A position is
-- null in a sample where the provider has none (a player not yet on).
{% set hz = 5 %}
{% set before_s = 10 %}
{% set after_s = 5 %}

with period_start as (
    select match_key, period_id, min(tick) as first_tick
    from {{ ref('int_tracking_ball_5hz') }}
    group by all
),

clips as (
    select
        m.*,
        greatest(m.entry_tick - {{ before_s * hz }}, p.first_tick) as start_tick,
        m.entry_tick + {{ after_s * hz }} as end_tick
    from {{ ref('int_replay_moments') }} as m
    inner join period_start as p on m.match_key = p.match_key and m.period_id = p.period_id
),

grid as (
    select c.match_key, c.clip_no, c.period_id, unnest(range(c.start_tick, c.end_tick + 1)) as tick
    from clips as c
),

ball as (
    select
        g.match_key,
        g.clip_no,
        list(
            case when b.x is null then null else [round(b.x, 2), round(b.y, 2)] end
            order by g.tick
        ) as ball_xy
    from grid as g
    left join {{ ref('int_tracking_ball_5hz') }} as b
        on g.match_key = b.match_key and g.period_id = b.period_id and g.tick = b.tick
    group by all
),

clip_players as (
    select distinct g.match_key, g.clip_no, p.player_key, p.team_key
    from grid as g
    inner join {{ ref('int_tracking_players_5hz') }} as p
        on g.match_key = p.match_key and g.period_id = p.period_id and g.tick = p.tick
),

players as (
    select
        cp.match_key,
        cp.clip_no,
        list(
            {
                'key': cp.player_key,
                'side': case when cp.team_key = m.home_team_key then 'home' else 'away' end,
                'no': l.jersey_no,
                'name': coalesce(l.display_name, l.player_name),
                'xy': cp.xy
            }
            order by cp.team_key = m.home_team_key desc, l.jersey_no
        ) as players
    from (
        select
            cp.match_key, cp.clip_no, cp.player_key, cp.team_key,
            list(
                case when p.x is null then null else [round(p.x, 2), round(p.y, 2)] end
                order by g.tick
            ) as xy
        from clip_players as cp
        inner join grid as g on cp.match_key = g.match_key and cp.clip_no = g.clip_no
        left join {{ ref('int_tracking_players_5hz') }} as p
            on g.match_key = p.match_key and g.period_id = p.period_id
            and g.tick = p.tick and cp.player_key = p.player_key
        group by all
    ) as cp
    inner join {{ ref('dim_match') }} as m on cp.match_key = m.match_key
    left join {{ ref('stg_lineups') }} as l
        on cp.match_key = l.match_key and cp.player_key = l.player_key
    group by all
)

select
    {{ key('c.match_key', "'clip:' || c.clip_no") }} as clip_key,
    c.match_key,
    c.clip_no,
    c.period_id,
    c.entry_s,
    c.start_tick / {{ hz }}.0 as start_s,
    c.attacking,
    {{ hz }} as hz,
    (c.end_tick - c.start_tick + 1)::integer as samples,
    to_json({'ball': b.ball_xy, 'players': pl.players}) as payload
from clips as c
inner join ball as b on c.match_key = b.match_key and c.clip_no = b.clip_no
inner join players as pl on c.match_key = pl.match_key and c.clip_no = pl.clip_no
