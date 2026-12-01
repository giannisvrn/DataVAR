# DataVAR

A football scouting app built on open data, and the pipeline behind it.

**Live: [datavar-app.vercel.app](https://datavar-app.vercel.app)**

The pipeline loads event and tracking data from three providers into one model, values every action, trains its own xG model and publishes the results to Postgres. The app reads those tables to search and compare players, review matches and replay tracked moments. A pipeline page shows the latest run, its data-quality checks and the lineage, so you can see how the data was built.

## What's in the app

| Page | What it does |
|---|---|
| [Players](https://datavar-app.vercel.app/players) | Search player-seasons by competition, position, age, minutes or any metric |
| Player profile | Percentile chart against the position group, shot map, pass and carry maps, VAEP by match, the most similar players and why |
| [Compare](https://datavar-app.vercel.app/compare) | Up to three players side by side |
| [Matches](https://datavar-app.vercel.app/matches) | 1,774 matches: xG timeline, shot map and top players by VAEP. The 23 tracked matches add a replay of key moments and physical stats per player |
| [xG playground](https://datavar-app.vercel.app/xg) | Place a shot on the pitch and see how the model's xG changes. The model runs in the browser |
| [Pipeline](https://datavar-app.vercel.app/pipeline) | Latest run, data-quality results, row counts and the asset lineage |

## Architecture

```mermaid
flowchart LR
    SB[StatsBomb<br/>open data] --> K
    SC[SkillCorner<br/>open data] --> K
    MS[Metrica<br/>sample data] --> K
    K[Loaders<br/>kloppy] --> P[(Raw Parquet)]
    P --> V[VAEP and xT<br/>socceraction]
    P --> D
    V --> D[dbt on DuckDB<br/>staging → marts]
    D --> X[xG model and<br/>player similarity]
    X --> D
    D --> PG[(Postgres<br/>Supabase)]
    PG --> APP[Next.js app<br/>Vercel]
    DG{{Dagster: assets, checks, run history}} -.-> K & V & D
```

- Loading: Python 3.12 with `uv`. kloppy reads each provider into one format, and the loaders write Parquet with a data contract checked on every load.
- Transforms: dbt on DuckDB, in three layers: staging, intermediate and marts (30 models, 168 tests). Two Python models train xG and compute player similarity.
- Orchestration: Dagster runs the whole job as assets with asset checks. A sensor copies each run's results into the tables behind the pipeline page.
- Serving: `fdp publish` builds an app schema in Postgres and swaps it in atomically, so the site never sees a half-published state.
- App: Next.js 16 with React Server Components and Tailwind. Every chart is hand-written SVG.
- CI: GitHub Actions runs ruff, mypy and pytest, builds dbt against a test match, publishes it to a throwaway Postgres, then typechecks, lints, tests and builds the app.

## Data

| Source | What it gives | Used for |
|---|---|---|
| [StatsBomb open data](https://github.com/statsbomb/open-data) | Events for 9 competition-seasons (the 2015/16 top five leagues, Bundesliga 2023/24, World Cup 2022, Euro 2020 and 2024), with 360 freeze-frames for some | xG, VAEP, xT, player profiles, match pages |
| [SkillCorner open data](https://github.com/SkillCorner/opendata) | Broadcast tracking at 10 fps for 20 A-League 2024/25 matches | Replays and physical stats |
| [Metrica Sports sample data](https://github.com/metrica-sports/sample-data) | Events and tracking at 25 fps for 3 anonymised matches | A second tracking provider in the same model |

In total: 1,774 matches, 6.4 million events, 3.5 million valued actions and 43,684 shots.

No provider data is stored in this repo. The pipeline downloads it from each provider's public repository, and the tests fetch the one StatsBomb match they need.

## Models

### xG

A logistic regression and a gradient-boosted model, trained on 43,194 non-penalty StatsBomb shots. The features are distance, angle, body part, technique and play pattern, plus opponents in the shooting cone and the keeper's position from 360 freeze-frames where they exist. Each shot is scored by a model that never saw its match, and compared with StatsBomb's own xG on the same shots:

| Model | Log loss | Brier score |
|---|---|---|
| Logistic regression | 0.2526 | 0.0714 |
| Gradient boosting | 0.2513 | 0.0712 |
| StatsBomb xG | 0.2494 | 0.0702 |

StatsBomb's model is still better, partly because it uses information the open data leaves out, such as the height of the ball. Ours falls furthest behind on shots from inside 6 metres and on headers, and does slightly better on free kicks and shots from 25 metres or more. Calibration plots are in [`analysis/`](analysis/xg_evaluation.ipynb). The playground uses the logistic model, exported to JSON, and a test checks that the browser and Python give the same numbers.

### VAEP and xT

Computed with [socceraction](https://github.com/ML-KULeuven/socceraction). VAEP is trained out of fold (5 folds over matches), so no match is valued by a model that saw it.

### Player similarity

Cosine similarity on per-90 features standardised within position group. The profile shows which features make two players similar.

### Physical stats

Tracking from both providers is resampled to 5 Hz. Steps faster than 10 m/s are dropped as tracking glitches. Sprints need a second above 7 m/s and end below 6.5 m/s, and top speed is the fastest speed held for a full second. SkillCorner's broadcast tracking covers about three quarters of a match, so per-90 figures use tracked minutes. Sprint counts depend on the provider and are best compared within one.

## Running it locally

You need [uv](https://docs.astral.sh/uv/), Node 22 and Postgres.

```bash
# Pipeline: download, load, value, build and test (an hour or more the first time)
uv sync
uv run fdp dagster job execute -m football_pipeline.definitions -j daily_refresh

# Dagster UI, to see the assets and runs
uv run fdp dagster dev

# Publish to a local Postgres
createdb datavar
uv run fdp status sync
uv run fdp publish --dsn postgresql://localhost/datavar

# App
cd app
cp env.example .env.local
npm install
npm run dev
```

Checks: `uv run pytest`, `uv run fdp dbt build`, and `npm run typecheck`, `npm run lint` and `npm test` in `app/`.

## Repo layout

```
pipeline/    loaders, Dagster definitions, valuation, xG, publishing (the fdp CLI)
pipeline/dbt dbt project: staging, intermediate, marts and tests
app/         Next.js app
analysis/    xG evaluation notebook and figures
data/        git-ignored: raw Parquet, the DuckDB warehouse, Dagster's run history
```

## Next

A computer vision pipeline that turns video of a match filmed with one phone into tracking data in the same format, loaded by the pipeline like any other provider and measured against SoccerNet's labelled clips.

## Credits

Event data: [StatsBomb open data](https://github.com/statsbomb/open-data), used under the StatsBomb Public Data User Agreement. Tracking data: [SkillCorner open data](https://github.com/SkillCorner/opendata) and [Metrica Sports sample data](https://github.com/metrica-sports/sample-data). The xG, xT, VAEP and similarity numbers come from this project's models, not from the providers.

Built by Ioannis Vryonis.
