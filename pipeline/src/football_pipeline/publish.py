"""Publish what the app reads from the DuckDB warehouse to Postgres (Supabase).

The app never sees the full warehouse. This module copies a small, app-shaped
set of tables into the Postgres schema `app`:

- player_seasons: fct_player_season with names, team, competition, the URL
  slug and accent-free search text worked out here, so the app needs no
  DuckDB-only functions.
- competitions, similar_players, shots (non-penalty), player_matches, zones.
- matches, match_shots, match_players, physical, replay_clips: the match pages.
- pipeline_runs, dq_results, table_row_counts, lineage_nodes, lineage_edges,
  pipeline_info: the ops schema, when it exists.

Tables are written to `app_staging` first and swapped in with one Postgres
transaction, so readers see either the old data or the new data, never a mix.
Counts are cast to integer so the app gets plain numbers back.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

import duckdb

log = logging.getLogger(__name__)

SCHEMA = "app"
STAGING = "app_staging"

SLUG = "regexp_replace({col}, '[^a-zA-Z0-9]+', '-', 'g')"
SEARCH = "lower(strip_accents({col}))"
TEAMS = "coalesce(m.home_team_name, '') || ' ' || coalesce(m.away_team_name, '')"


def _cast_counts(con: duckdb.DuckDBPyConnection, table: str, alias: str) -> str:
    """Select every column of `table`, with whole-number columns as INTEGER."""
    cols = con.execute(f"describe {table}").fetchall()
    out = []
    for name, dtype, *_ in cols:
        if dtype in ("HUGEINT", "BIGINT", "UBIGINT"):
            out.append(f'{alias}."{name}"::integer as "{name}"')
        else:
            out.append(f'{alias}."{name}"')
    return ",\n        ".join(out)


def app_queries(con: duckdb.DuckDBPyConnection) -> dict[str, str]:
    """name -> DuckDB SELECT that produces the published table."""
    season_cols = _cast_counts(con, "marts.fct_player_season", "f")
    queries = {
        "competitions": """
            select c.competition_season_key as key, c.label, c.first_match_date,
                   count(*)::integer as players, bool_or(f.is_percentile_eligible) as has_pct
            from marts.fct_player_season f
            join marts.dim_competition c using (competition_season_key)
            group by c.competition_season_key, c.label, c.first_match_date
        """,
        "player_seasons": f"""
            select
                {SLUG.format(col="f.player_season_key")} as slug,
                p.display_name as name,
                p.player_name as full_name,
                p.country_name as country,
                t.team_name as team,
                c.label as competition,
                c.first_match_date as competition_start,
                {SEARCH.format(col="p.display_name")} as name_search,
                {SEARCH.format(col="coalesce(p.player_name, '')")} as full_name_search,
                {SEARCH.format(col="coalesce(t.team_name, '')")} as team_search,
                {season_cols}
            from marts.fct_player_season f
            join marts.dim_player p using (player_key)
            join marts.dim_competition c using (competition_season_key)
            left join marts.dim_team t on t.team_key = f.team_key
        """,
        "similar_players": f"""
            select
                {SLUG.format(col="s.player_season_key")} as slug,
                {SLUG.format(col="s.similar_player_season_key")} as similar_slug,
                s.rank::integer as rank, s.similarity,
                p.display_name as name, t.team_name as team, c.label as competition,
                s.driver_1, s.driver_2, s.driver_3,
                s.driver_1_share, s.driver_2_share, s.driver_3_share
            from marts.player_similarity s
            join marts.fct_player_season f on f.player_season_key = s.similar_player_season_key
            join marts.dim_player p on p.player_key = f.player_key
            join marts.dim_competition c on c.competition_season_key = f.competition_season_key
            left join marts.dim_team t on t.team_key = f.team_key
        """,
        "shots": """
            select s.player_key, m.competition_season_key, s.x, s.y, s.xg, s.is_goal, s.result,
                   s.body_part_type as body_part, s.match_minute as minute, m.label as match
            from marts.fct_shots s
            join marts.dim_match m using (match_key)
            where not s.is_penalty
        """,
        "player_matches": """
            select pm.player_key, pm.competition_season_key, pm.match_date,
                   o.team_name as opponent, pm.is_home, pm.minutes_played as minutes,
                   pm.vaep, pm.npxg, pm.xa, pm.non_penalty_goals::integer as goals
            from marts.fct_player_match pm
            left join marts.dim_team o on o.team_key = pm.opponent_team_key
            where pm.has_event_data
        """,
        "zones": """
            select player_season_key, action_type, zone_x::integer as zone_x,
                   zone_y::integer as zone_y, actions::integer as actions,
                   completed::integer as completed, progressive::integer as progressive,
                   prog_dx, prog_dy, share_of_actions
            from marts.fct_player_season_zones
        """,
        "matches": f"""
            select
                {SLUG.format(col="m.match_key")} as slug,
                m.match_key, m.provider, m.competition_season_key, c.label as competition,
                m.match_date, m.kick_off, m.label,
                m.home_team_name as home_team, m.away_team_name as away_team,
                m.home_score::integer as home_score, m.away_score::integer as away_score,
                m.competition_stage as stage, m.stadium_name as stadium, m.referee_name as referee,
                m.went_to_extra_time, m.had_penalty_shootout,
                m.has_event_data, m.has_360, m.has_tracking,
                m.pitch_length_m, m.pitch_width_m,
                x.home_xg, x.away_xg,
                {SEARCH.format(col=TEAMS)} as teams_search,
                (select count(*) from marts.fct_replay_clips r
                 where r.match_key = m.match_key)::integer as replay_clips
            from marts.dim_match m
            join marts.dim_competition c using (competition_season_key)
            left join (
                select s.match_key,
                       sum(s.xg) filter (where s.team_key = dm.home_team_key) as home_xg,
                       sum(s.xg) filter (where s.team_key = dm.away_team_key) as away_xg
                from marts.fct_shots s
                join marts.dim_match dm using (match_key)
                group by s.match_key
            ) x on x.match_key = m.match_key
        """,
        "match_shots": f"""
            select
                s.match_key,
                case when s.team_key = m.home_team_key then 'home' else 'away' end as side,
                p.display_name as player,
                {SLUG.format(col="f.player_season_key")} as player_slug,
                s.period_id::integer as period, s.match_minute as minute,
                s.x, s.y, s.xg, s.is_goal, s.is_penalty, s.result, s.body_part_type as body_part
            from marts.fct_shots s
            join marts.dim_match m using (match_key)
            left join marts.dim_player p on p.player_key = s.player_key
            left join marts.fct_player_season f
                on f.player_key = s.player_key
                and f.competition_season_key = m.competition_season_key
        """,
        "match_players": f"""
            select
                pm.match_key,
                case when pm.team_key = m.home_team_key then 'home' else 'away' end as side,
                p.display_name as player,
                {SLUG.format(col="f.player_season_key")} as player_slug,
                pm.position, pm.is_starter, pm.minutes_played as minutes,
                pm.vaep, pm.offensive_vaep, pm.defensive_vaep,
                pm.goals::integer as goals, pm.xg, pm.xa,
                pm.shots::integer as shots, pm.key_passes::integer as key_passes,
                pm.progressive_passes::integer as progressive_passes,
                pm.progressive_carries::integer as progressive_carries
            from marts.fct_player_match pm
            join marts.dim_match m using (match_key)
            left join marts.dim_player p on p.player_key = pm.player_key
            left join marts.fct_player_season f
                on f.player_key = pm.player_key
                and f.competition_season_key = m.competition_season_key
            where pm.has_event_data
        """,
        "physical": """
            select
                ph.match_key,
                case when ph.team_key = m.home_team_key then 'home' else 'away' end as side,
                coalesce(l.display_name, l.player_name, p.display_name) as player,
                l.jersey_no::integer as jersey_no,
                ph.minutes_tracked, ph.distance_m, ph.hsr_distance_m, ph.sprint_distance_m,
                ph.sprints::integer as sprints, ph.top_speed_kmh, ph.distance_per90_m
            from marts.fct_physical_match ph
            join marts.dim_match m using (match_key)
            left join marts.dim_player p on p.player_key = ph.player_key
            left join staging.stg_lineups l
                on l.match_key = ph.match_key and l.player_key = ph.player_key
        """,
        "replay_clips": """
            select match_key, clip_no::integer as clip_no, period_id::integer as period,
                   entry_s, start_s, attacking, hz::integer as hz, samples,
                   payload::varchar as payload
            from marts.fct_replay_clips
        """,
    }
    has_ops = con.execute(
        "select count(*) from information_schema.tables where table_schema = 'ops'"
    ).fetchone()
    if has_ops and has_ops[0]:
        for t in (
            "pipeline_runs",
            "dq_results",
            "table_row_counts",
            "lineage_nodes",
            "lineage_edges",
            "pipeline_info",
        ):
            queries[t] = f"select {_cast_counts(con, f'ops.{t}', 'o')} from ops.{t} as o"
    return queries


INDEXES = [
    "create unique index on {s}.player_seasons (slug)",
    "create index on {s}.player_seasons (player_key)",
    "create index on {s}.player_seasons (competition_season_key)",
    "create index on {s}.similar_players (slug, rank)",
    "create index on {s}.shots (player_key, competition_season_key)",
    "create index on {s}.player_matches (player_key, competition_season_key)",
    "create index on {s}.zones (player_season_key)",
    "create unique index on {s}.matches (slug)",
    "create index on {s}.matches (match_date)",
    "create index on {s}.match_shots (match_key)",
    "create index on {s}.match_players (match_key)",
    "create index on {s}.physical (match_key)",
    "create unique index on {s}.replay_clips (match_key, clip_no)",
]
OPS_INDEXES = ["create index on {s}.dq_results (run_id)"]


@dataclass(frozen=True)
class PublishResult:
    tables: dict[str, int]


def resolve_dsn(dsn: str | None) -> str:
    value = dsn or os.environ.get("DATABASE_URL")
    if not value:
        raise ValueError("No Postgres connection: pass --dsn or set DATABASE_URL.")
    return value


def publish(warehouse: Path, dsn: str) -> PublishResult:
    """Copy the app tables to Postgres and swap them in atomically."""
    # An in-memory session: the warehouse attached read-only (dbt and the app
    # can keep using it) and Postgres attached read-write. A read-only main
    # database would make every attached database read-only too.
    con = duckdb.connect()
    try:
        con.execute("install postgres; load postgres;")
        con.execute("attach ? as wh (read_only)", [str(warehouse)])
        con.execute("use wh")
        # The DSN carries a password: pass it as a parameter, never in SQL text or logs.
        con.execute("attach ? as pg (type postgres)", [dsn])
        # postgres_execute runs one statement per call.
        con.execute("call postgres_execute('pg', ?)", [f"drop schema if exists {STAGING} cascade"])
        con.execute("call postgres_execute('pg', ?)", [f"create schema {STAGING}"])
        counts: dict[str, int] = {}
        queries = app_queries(con)
        for name, sql in queries.items():
            con.execute(f"create table pg.{STAGING}.{name} as {sql}")
            row = con.execute(f"select count(*) from pg.{STAGING}.{name}").fetchone()
            counts[name] = int(row[0]) if row else 0
            log.info("Published %s: %d rows", name, counts[name])

        ddl = [i.format(s=STAGING) for i in INDEXES]
        if "dq_results" in queries:
            ddl += [i.format(s=STAGING) for i in OPS_INDEXES]
        # One DO block is one statement and one transaction: readers see the old
        # schema or the new one, never a half-published mix.
        swap = (
            "do $swap$ begin "
            + " ".join(f"{d};" for d in ddl)
            + f" drop schema if exists {SCHEMA} cascade;"
            + f" alter schema {STAGING} rename to {SCHEMA};"
            + " end $swap$"
        )
        con.execute("call postgres_execute('pg', ?)", [swap])
        con.execute("detach pg")
    finally:
        con.close()
    return PublishResult(tables=counts)
