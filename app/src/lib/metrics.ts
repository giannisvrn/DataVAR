/** Percentile groups map to the --g1..--g4 tokens; 0 means the accent colour. */
export type MetricGroup = 0 | 1 | 2 | 3 | 4;

export const GROUP_COLOR: Record<MetricGroup, string> = {
  0: "var(--accent)",
  1: "var(--g1)",
  2: "var(--g2)",
  3: "var(--g3)",
  4: "var(--g4)",
};

export const GROUP_NAME: Record<Exclude<MetricGroup, 0>, string> = {
  1: "Shooting",
  2: "Creating",
  3: "Carrying",
  4: "Defending",
};

type MetricDef = { label: string; short: string; group: MetricGroup; unit?: "%" };

/** Every metric with a percentile in fct_player_season (dbt macro scouting_metrics). */
export const METRICS = {
  non_penalty_goals_per90: { label: "Non-penalty goals", short: "NP goals", group: 1 },
  npxg_per90: { label: "Non-penalty xG", short: "npxG", group: 1 },
  shots_per90: { label: "Shots", short: "Shots", group: 1 },
  xa_per90: { label: "Expected assists", short: "xA", group: 2 },
  key_passes_per90: { label: "Key passes", short: "Key passes", group: 2 },
  progressive_passes_per90: { label: "Progressive passes", short: "Prog. passes", group: 2 },
  passes_into_box_per90: { label: "Passes into the box", short: "Box passes", group: 2 },
  passes_into_final_third_per90: { label: "Passes into the final third", short: "Final third", group: 2 },
  crosses_per90: { label: "Crosses", short: "Crosses", group: 2 },
  pass_completion_pct: { label: "Pass completion", short: "Pass %", group: 2, unit: "%" },
  xt_added_per90: { label: "xT added", short: "xT", group: 2 },
  progressive_carries_per90: { label: "Progressive carries", short: "Prog. carries", group: 3 },
  take_ons_completed_per90: { label: "Successful take-ons", short: "Take-ons", group: 3 },
  take_on_success_pct: { label: "Take-on success", short: "Take-on %", group: 3, unit: "%" },
  tackles_interceptions_per90: { label: "Tackles + interceptions", short: "Tkl + Int", group: 4 },
  pressures_per90: { label: "Pressures", short: "Pressures", group: 4 },
  ball_recoveries_per90: { label: "Ball recoveries", short: "Recoveries", group: 4 },
  aerial_duels_won_per90: { label: "Aerial duels won", short: "Aerials", group: 4 },
  aerial_win_pct: { label: "Aerial win rate", short: "Aerial %", group: 4, unit: "%" },
  defensive_vaep_per90: { label: "Defensive VAEP", short: "Def. VAEP", group: 4 },
  offensive_vaep_per90: { label: "Offensive VAEP", short: "Off. VAEP", group: 0 },
  vaep_per90: { label: "VAEP", short: "VAEP", group: 0 },
} as const satisfies Record<string, MetricDef>;

export type MetricKey = keyof typeof METRICS;

export function metricLabel(key: string): string {
  return (METRICS as Record<string, MetricDef>)[key]?.label ?? key.replace(/_per90$/, "").replaceAll("_", " ");
}

export function formatMetric(key: MetricKey, value: number | null): string {
  if (value == null) return "–";
  return (METRICS[key] as MetricDef).unit === "%" ? `${value.toFixed(0)}%` : value.toFixed(2);
}

/** Pizza templates per scouting position, ordered by group so slices of a colour sit together. */
export const TEMPLATES: Record<string, MetricKey[]> = {
  Striker: [
    "non_penalty_goals_per90", "npxg_per90", "shots_per90",
    "xa_per90", "key_passes_per90", "passes_into_box_per90",
    "progressive_carries_per90", "take_ons_completed_per90",
    "pressures_per90", "aerial_duels_won_per90",
  ],
  "Attacking midfield / winger": [
    "non_penalty_goals_per90", "npxg_per90", "shots_per90",
    "xa_per90", "key_passes_per90", "passes_into_box_per90",
    "progressive_carries_per90", "take_ons_completed_per90",
    "tackles_interceptions_per90", "pressures_per90",
  ],
  "Central midfield": [
    "npxg_per90",
    "xa_per90", "key_passes_per90", "progressive_passes_per90", "passes_into_final_third_per90", "pass_completion_pct",
    "progressive_carries_per90",
    "tackles_interceptions_per90", "pressures_per90", "ball_recoveries_per90",
  ],
  "Full-back": [
    "xa_per90", "crosses_per90", "progressive_passes_per90", "passes_into_box_per90",
    "progressive_carries_per90", "take_ons_completed_per90",
    "tackles_interceptions_per90", "pressures_per90", "ball_recoveries_per90", "aerial_duels_won_per90",
  ],
  "Centre-back": [
    "progressive_passes_per90", "passes_into_final_third_per90", "pass_completion_pct",
    "progressive_carries_per90",
    "tackles_interceptions_per90", "pressures_per90", "ball_recoveries_per90",
    "aerial_duels_won_per90", "aerial_win_pct", "defensive_vaep_per90",
  ],
  // The event data has no goalkeeping models yet, so keepers get their passing and defending.
  Goalkeeper: [
    "progressive_passes_per90", "passes_into_final_third_per90", "pass_completion_pct",
    "ball_recoveries_per90", "defensive_vaep_per90",
  ],
};

export const SEARCH_METRICS = [
  { key: "npxg_per90", label: "npxG", title: "Non-penalty xG per 90", group: 1 },
  { key: "xa_per90", label: "xA", title: "Expected assists per 90", group: 2 },
  { key: "key_passes_per90", label: "Key passes", title: "Key passes per 90", group: 2 },
  { key: "progressive_carries_per90", label: "Prog. carries", title: "Progressive carries per 90", group: 3 },
  { key: "tackles_interceptions_per90", label: "Tkl + Int", title: "Tackles and interceptions per 90", group: 4 },
  { key: "vaep_per90", label: "VAEP", title: "VAEP per 90: the value a player's actions add to their team's chance of scoring and not conceding", group: 0 },
] as const satisfies readonly { key: MetricKey; label: string; title: string; group: MetricGroup }[];

export type SearchMetricKey = (typeof SEARCH_METRICS)[number]["key"];

export const POSITIONS = [
  { value: "Goalkeeper", short: "GK" },
  { value: "Centre-back", short: "CB" },
  { value: "Full-back", short: "FB" },
  { value: "Central midfield", short: "CM" },
  { value: "Attacking midfield / winger", short: "AM / W" },
  { value: "Striker", short: "ST" },
] as const;

export function positionShort(value: string): string {
  return POSITIONS.find((p) => p.value === value)?.short ?? "–";
}

export const MINUTE_OPTIONS = [0, 270, 450, 900, 1800] as const;

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
