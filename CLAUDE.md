# Football Data Platform: rules for Claude

Read `SPEC.md` before starting work. It holds the plan, the architecture and the checklist.

## Always-on skills

1. Use the design-taste-frontend skill for all UI work. Load it before writing or changing anything visual: pages, components, charts, colours, spacing, empty states. This applies to small tweaks too. Follow the design direction and references in the "The app" section of `SPEC.md`.
2. Use the humanizer skill for all prose people will read. Run it on the README, the write-up, blog and LinkedIn posts, UI copy (labels, empty states, tooltips), cover letters and the `SPEC.md` text itself. Code comments and commit messages are exempt.

If either skill seems to conflict with `SPEC.md`, ask before choosing.

## Working rules

- Use the shadcn MCP (`.mcp.json`) to find and add components and blocks. Don't hand-write a component shadcn already provides.
- Use only open data with a licence that allows it: StatsBomb open data, SkillCorner open data, Metrica sample data, SoccerNet, and our own filmed footage. Never scrape Wyscout, Sofascore, FBref, Transfermarkt or broadcast video.
- Credit StatsBomb and SkillCorner wherever their data appears in the app and the write-up.
- Tick off items in the `SPEC.md` checklist as they're finished, and add new items there before starting work that isn't on it.
- Finish what you start. The user wants working code built for them, so don't turn tasks into exercises or tutorials.
