# App

The scouting app for the football data platform. It is a Next.js 16 app that reads the marts in `../data/warehouse.duckdb` read-only.

## Run it

Build the warehouse first (`uv run fdp dbt build` from the repo root), then:

```bash
npm install
npm run dev
```

Set `FDP_DATA_DIR` to read a warehouse somewhere other than `../data`.

## Design

The design system is Floodlight, described in the "Design system: Floodlight" section of `../SPEC.md`. Its tokens live in `src/app/globals.css`, and components take colours from them through Tailwind utilities such as `bg-surface` and `text-ink-2`.
