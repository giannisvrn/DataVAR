{{ config(meta={'dagster': {'ref': {'name': 'dim_match'}}}) }}
-- For matches with event data, goals from shots plus own goals must add up to
-- the final score for both teams (penalty shootouts excluded).
with goals as (
    select
        e.match_key,
        case when e.is_own_goal
            then case when e.team_key = m.home_team_key then m.away_team_key else m.home_team_key end
            else e.team_key
        end as scoring_team_key
    from {{ ref('fct_events') }} as e
    inner join {{ ref('dim_match') }} as m on e.match_key = m.match_key
    where e.event_type = 'SHOT' and e.result in ('GOAL', 'OWN_GOAL') and not e.is_penalty_shootout
),

per_team as (
    select
        m.match_key,
        m.label,
        m.home_score,
        m.away_score,
        count(*) filter (where g.scoring_team_key = m.home_team_key) as home_goals,
        count(*) filter (where g.scoring_team_key = m.away_team_key) as away_goals
    from {{ ref('dim_match') }} as m
    left join goals as g on m.match_key = g.match_key
    where m.has_event_data and m.home_score is not null
    group by all
)

select * from per_team
where home_goals != home_score or away_goals != away_score
