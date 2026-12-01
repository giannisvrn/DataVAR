# App

The scouting app: Next.js 16, shadcn/ui and Tailwind, built from
[next-shadcn-dashboard-starter](https://github.com/Kiranism/next-shadcn-dashboard-starter)
(MIT, see `LICENSE`).

It reads the marts in `../data/warehouse.duckdb` (built by `uv run fdp dbt build`
from the repo root) through `src/lib/db.ts`. Set `FDP_DATA_DIR` to read a
warehouse somewhere else.

```bash
npm install
npm run dev
```

Data: StatsBomb, SkillCorner and Metrica Sports open data.
