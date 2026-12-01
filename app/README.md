# App

The DataVAR scouting app. It is a Next.js 16 app that reads the `app` schema in Postgres, which `uv run fdp publish` writes from the DuckDB warehouse. In production that Postgres is Supabase.

## Run it

Build the warehouse (`uv run fdp dbt build` from the repo root), publish it to a local Postgres, then start the app:

```bash
createdb datavar
uv run fdp publish --dsn postgresql://localhost/datavar   # from the repo root
cp env.example .env.local                                  # in app/
npm install
npm run dev
```

`npm test` checks the browser xG model against scikit-learn and the shot geometry against the dbt SQL.

## Design

The design system is Floodlight, described in the "Design system: Floodlight" section of `../SPEC.md`. Its tokens live in `src/app/globals.css`, and components take colours from them through Tailwind utilities such as `bg-surface` and `text-ink-2`.
