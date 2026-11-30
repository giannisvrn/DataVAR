-- No team has more than 11 players in a tracking frame. At a substitution the
-- player going off and the one coming on can both be tracked for a moment, so
-- 12 is allowed for up to 25 frames (1 s at 25 fps) per match; 13+ never is.
with per_frame as (
    select match_key, frame_id, team_key, count(*) as players
    from {{ ref('stg_tracking_players') }}
    group by all
    having count(*) > 11
)

select match_key, max(players) as max_players, count(*) as frames_over_11
from per_frame
group by match_key
having max(players) > 12 or count(*) > 25
