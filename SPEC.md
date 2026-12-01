# DataVAR: spec and checklist

DataVAR is data plus VAR, the video assistant referee: the project turns match video into data and reviews it. The app runs at the free Vercel address until there's a reason to buy a domain.

## Why this exists

I'm moving to Copenhagen on 22 January 2027 for an MSc and want a job in football: data engineer, data analyst or software engineer at a club, at Veo, at Better Collective or similar. My CV already shows the data engineering. This project shows I understand football data.

The project follows one line: match video → tracking data → pipeline → analysis.

- The platform loads open football data from several providers into one model, runs it on a schedule with tests, and serves a scouting app.
- The CV pipeline turns footage of a match I film myself into tracking data in the same format, and the platform loads it like any other provider.
- The write-up shows both, with one short scouting example built from the app.

Audience: club data teams (FC Copenhagen, Brøndby, FC Nordsjælland, FC Midtjylland), Veo, Better Collective. Each should be able to see in two minutes how I'd be useful to them.

## Hard rules

- Deadline: the live app and the write-up public by 22 January 2027. The GitHub repo stays private (decided 1 December); recruiters who want the code get read access as collaborators.
- The CV work stops on 14 January wherever it has got to. A working pipeline with documented limits is worth more than an unfinished one.
- Open data only (see the data table). Credit the providers.
- Skills: humanizer for every piece of prose people will read. Details in `CLAUDE.md`.

## Architecture

```
StatsBomb open data ──┐
SkillCorner open data ┤
Metrica sample data ──┼─► kloppy ─► raw Parquet ─► dbt (DuckDB) ─► marts ─► Postgres ─► Next.js app
Our CV pipeline ──────┘    (one format)            staging → marts     (Supabase)
                                   ▲
                         Dagster runs it all: schedules, retries, asset checks
```

| Layer | Choice | Why |
|---|---|---|
| Loading | Python 3.12, `uv`, `kloppy` | kloppy is the open-source library for reading different providers into one format |
| Storage (build) | Parquet + DuckDB | Fast and free, and dbt-duckdb works well on one laptop |
| Transforms | dbt (`dbt-duckdb`) | Tests, docs and lineage come for free, and it's in most DE job ads |
| Football models | `socceraction` (VAEP, xT), scikit-learn (own xG) | The standard libraries |
| Orchestration | Dagster | Asset-based, with checks and a UI worth showing in screenshots |
| Serving | Postgres on Supabase | I already know it; the app only reads finished marts |
| App | Next.js 16, Recharts, custom SVG pitch | |
| Static charts | `mplsoccer` | For the write-up |
| CV | `ultralytics` YOLO, `supervision` (ByteTrack), OpenCV | |
| Deploy | Vercel (app), GitHub Actions (CI, scheduled pipeline run) | |

## Repo layout

```
DataVAR/
├── CLAUDE.md, SPEC.md, README.md
├── pipeline/        Python: loaders, Dagster definitions, xG model
│   └── dbt/         dbt project (staging, intermediate, marts)
├── cv/              detection, tracking, team split, homography, export
├── app/             Next.js app
├── analysis/        notebooks and mplsoccer figures for the write-up
└── data/            gitignored: raw downloads, Parquet, DuckDB file
```

## Data sources

| Source | What it gives | Use | Check before using |
|---|---|---|---|
| [StatsBomb open data](https://github.com/statsbomb/open-data) | Event data for several full competitions, 360 freeze-frames for some | Main event data: xG, xT, VAEP, player profiles | Licence terms and attribution format |
| [SkillCorner open data](https://github.com/SkillCorner/opendata) | Broadcast tracking data for a small set of matches | Tracking features, pitch control, target format for CV output | Checked 1 Dec: 20 A-League 2024/25 matches at 10 fps, MIT licence |
| [Metrica sample data](https://github.com/metrica-sports/sample-data) | A few anonymised matches with events and tracking | Second tracking provider, proves the format work | |
| [SoccerNet](https://www.soccer-net.org/) tracking | Labelled video clips | Measuring the CV pipeline's accuracy | Requires signing their NDA |
| Our own footage | Phone video of an amateur match | CV demo, Veo-style single camera | Ask the players before publishing |

## Data model (marts)

| Table | Grain | Notes |
|---|---|---|
| `dim_competition`, `dim_match`, `dim_team`, `dim_player` | one row per entity | Provider IDs mapped to our own keys |
| `fct_events` | one row per event | kloppy's standard event types and our pitch coordinates |
| `fct_shots` | one row per shot | Our xG next to StatsBomb's xG |
| `fct_actions_valued` | one row per action | VAEP and xT values |
| `fct_player_match` | player × match | Minutes, per-90 stats, xG, xA, VAEP |
| `fct_player_season` | player × competition-season | Percentiles within position group |
| `fct_player_season_zones` | player-season × pass or carry × zone | Where passes and carries start on a 6 × 5 grid, with the average progressive direction. Feeds the app's pass and carry maps |
| `player_similarity` | player × player (top 20) | Cosine similarity on standardised per-90 features |
| `fct_tracking_frames` | frame × player | Partitioned Parquet, stays out of Postgres |
| `fct_physical_match` | player × match | Distance, high-speed running, sprints, top speed from tracking |
| `fct_replay_clips` | clip | Key moments cut from tracking as JSON, for the replay on the match page |
| `ops.pipeline_runs`, `ops.dq_results` | one row per run, one per check in a run | Copied from Dagster's run history by `fdp status sync` and by sensors after every run. Feeds the app's pipeline status page |
| `ops.table_row_counts`, `ops.lineage_nodes`, `ops.lineage_edges` | table × run, asset, dependency | Row counts after each run and the current asset graph, for the same page |

## Football models

- xG: logistic regression first, then gradient boosting, trained on StatsBomb shots (distance, angle, body part, shot type, and 360 freeze-frame features where present). Report log loss, Brier score and a calibration plot against StatsBomb's own xG, and say where mine is worse.
- xT and VAEP: via `socceraction`, trained on StatsBomb events.
- Similarity: per-90 features, standardised within position, cosine similarity. Show which features drive each match so scouts can see why two players count as similar.
- Tracking metrics: distance, high-speed running and sprints. Add pitch control for one featured match if time allows.

## The app

| Page | Contents |
|---|---|
| Player search | Filter by competition, position, age, minutes and any metric; sortable table; quick compare |
| Player profile | Percentile radar, shot map, pass and carry maps, VAEP over time, similar players |
| Compare | Two or three players side by side |
| Match | Shot map, xG timeline, and a tracking replay with pitch control for matches with tracking data |
| CV lab | Original video next to the 2D reconstruction, with accuracy numbers and known failure cases |
| Pipeline | Last runs, row counts, data-quality results, lineage screenshot. This page is for data engineering recruiters |

### Design system: Floodlight

Picked on 1 December 2026 from four directions ([comparison page](https://claude.ai/artifact/T81vMQVFHES6WJT56UnqD4)).

- Dark first, with a light theme that keeps the same structure. The look comes from matchday broadcast graphics: names and big numbers in condensed capitals, a shirt-number badge in the player header, a pitch with mown stripes.
- Type: Barlow Condensed (600 to 700) for headings, player names, navigation and big figures. Barlow for text and tables, with tabular figures wherever numbers line up.
- Colour: navy-black surfaces (`#060A12` page, `#0C121D` cards) and an ice-blue accent (`#5BC8FF` in dark, `#0B6FB8` in light). Percentile charts use four group colours for shooting, creating, carrying and defending. Green and red mean above and below average and always come with a label.
- Percentiles: a pizza chart in those four groups, next to a table of per-90 values and percentiles. Distribution strips (the player against the whole position group) are an option for the profile page.
- Rules: a 4 px spacing grid, Lucide icons at 1.8 px stroke, 4 px corners, text contrast of at least 4.5:1 in both themes, visible keyboard focus, and 150 to 200 ms transitions that switch off with reduced motion.
- Tokens live in `app/src/app/globals.css`. Components take colours from tokens, never raw hex.

## CV pipeline

1. Detection: YOLO fine-tuned for players, goalkeepers, referees and the ball. Training runs on free Colab or Kaggle GPUs; inference runs on the Mac.
2. Tracking: ByteTrack via `supervision`. Keep IDs stable through occlusions where possible and log ID switches.
3. Teams: cluster shirt colours from player crops. Detect referees separately.
4. Pitch mapping: detect pitch keypoints or lines and fit a homography for each frame, or for each segment with a fixed camera.
5. Export: write tracking data in a format kloppy can read and load it through the normal pipeline.
6. Evaluation: HOTA and MOTA with TrackEval on SoccerNet clips. Publish the numbers and the failure cases.

Footage: film one amateur or 5-a-side match from a high, fixed position, landscape, at 1080p and 30 fps or better, with the whole pitch in view if possible.

## Checklist

### Weeks 1-2 (1-14 Dec): platform foundation
- [x] Repo, `uv` project, pre-commit, GitHub Actions CI
- [x] Download StatsBomb open data; loader via kloppy to raw Parquet
- [x] SkillCorner and Metrica loaders to the same raw format
- [x] dbt project: sources, staging models, `dim_*` tables
- [x] `fct_events`, `fct_shots`, `fct_player_match`
- [x] dbt tests: unique and not-null keys, accepted values, row counts per match
- [x] Dagster assets for loaders and dbt, a daily schedule, retries, asset checks
- [x] Own xG model, evaluation notebook, scores written back to `fct_shots`
- [x] VAEP and xT via socceraction into `fct_actions_valued`
- [x] `fct_player_season` with percentiles, and `player_similarity`

### Week 3 (15-21 Dec): app
- [x] Next.js app
- [x] Floodlight design system in the app: tokens, fonts, light and dark themes, shared components, app shell with provider credits
- [x] App job back in CI (typecheck, lint, build)
- [x] Marts published to Supabase Postgres: `fdp publish` copies the app tables (45 MB) into the `app` schema and swaps them in atomically; CI publishes to a throwaway Postgres on every push
- [x] Player search page: competition, position, minutes and up to three metric filters (percentile or per-90 value), sorting, quick compare. No age filter: StatsBomb open data has no birth dates
- [x] Player profile page: percentile pizza and table, shot map, VAEP by match, similar players, season switcher
- [x] Pass and carry maps on the player profile (zone mart `fct_player_season_zones`, no raw events in the app)
- [x] Compare page: up to three players, overlaid percentile radar, per-90 table, shot maps; reached from search, profiles and similar players
- [x] Pipeline status page: last run and next run, run history, data-quality results per layer, row counts, interactive lineage from the asset graph
- [x] xG playground: drag the shooter, keeper and defenders and watch our xG model (exported from Python, run in the browser) update, with the reasons. Export via `fdp xg export` or the `derived/xg_model_json` asset; parity tested in Python and in Node
- [x] Keep-alive on GitHub Actions every 3 days (`keepalive.yml`): a query against Supabase so the free project never pauses, plus a check of four live pages. Data is refreshed by hand: run the Dagster job locally, then `fdp status sync` and `fdp publish`. A weekly GitHub run was tried and dropped: valuation alone peaks at 8 GB, more than the hosted runner has
- [x] Deployed on Vercel, with a provider credit in the footer: https://datavar-app.vercel.app (fra1, next to Supabase in Frankfurt)

### Weeks 4-5 (22 Dec to 4 Jan): CV pipeline
- [ ] Film one match (ask the players first)
- [ ] SoccerNet NDA signed and tracking data downloaded
- [ ] Detection fine-tuned and evaluated
- [ ] Tracking and team split
- [ ] Homography to pitch coordinates
- [ ] Export to the kloppy-readable format

### Week 6 (5-14 Jan): connect and measure
- [ ] CV output loaded through Dagster as a fourth provider
- [ ] `fct_physical_match` for the filmed match
- [x] `fct_physical_match` for the SkillCorner and Metrica matches: distance, high-speed running, sprints and top speed per player, from tracking resampled to 5 Hz. Glitch steps above 10 m/s dropped, sprints counted with hysteresis, top speed held for a second. Per 90 is per tracked minute: SkillCorner's broadcast tracking covers about three quarters of a match
- [x] Replay clips: up to 8 key moments per tracked match (the ball entering a box), 15 seconds at 5 Hz each, packed as JSON (`fct_replay_clips`, 183 clips, 4.6 MB). A test checks every track has one position per sample
- [x] Match pages: a match list, and per match the score, xG timeline, shot map and top players by VAEP; tracking replay and physical stats where tracking exists
- [ ] Match page with tracking replay for the filmed match
- [ ] CV lab page
- [ ] TrackEval numbers on SoccerNet, plus a failure-case gallery
- [ ] 14 Jan: CV work stops here

### Week 7 (15-22 Jan): publish and apply
- [ ] StatsBomb licence: put the StatsBomb logo wherever their data appears (app footer, write-up, figures). The licence asks for the logo, so a text credit isn't enough
- [x] StatsBomb licence: the trimmed test match can't stay in the repo (clause 1.2.1 forbids distributing the data). The tests now download match 3869685 from StatsBomb on first use, trim it the same way and cache it outside the repo; CI fails if it can't
- [x] StatsBomb licence: the old fixture removed from git history with git filter-repo and force-pushed (1 Dec). Claude co-author lines removed from commit messages at the same time. The old commits stay reachable by SHA on GitHub. That's fine while the repo is private; if it ever goes public, recreate the repo or ask GitHub Support to purge them first
- [x] StatsBomb licence: the app shows analysis (per-90 stats, percentiles, models, shot and zone maps) and offers no export or API of event rows. The `app` schema in Supabase isn't exposed through Supabase's public API
- [x] Metrica sample data: checked 1 Dec. The repo has no licence, only a request to credit Metrica when the data is used publicly; the app footer and README do. The trimmed test fixtures can stay while the GitHub repo is private. If it ever goes public, the tests should download them instead, as for StatsBomb
- [ ] Register at statsbomb.com/resource-centre, as the licence asks
- [x] README with architecture diagram, run instructions and design decisions (run humanizer)
- [ ] Write-up: the full story plus one scouting example for a Superliga-style need (run humanizer)
- [ ] Demo video, 60 to 90 seconds
- [ ] LinkedIn post (run humanizer)
- [ ] Add the project to the CV (it replaces Submanagr) and update LinkedIn
- [ ] Messages to club analysts, Veo and Better Collective, each with the link

## Definition of done

- A fresh clone runs end to end from a single command, documented in the README.
- All dbt tests and Dagster checks pass in CI.
- The app is live, loads fast and works on a laptop screen and a phone.
- Every number in the write-up comes from the pipeline, and each model's known weak spots are written down.
- Data providers are credited everywhere their data appears.

## Open questions

- Which amateur match to film, and when
- Whether pitch control makes it in, or moves to after the move
