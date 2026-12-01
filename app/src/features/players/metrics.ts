// Season metrics shown in search, profiles and comparisons. Keys are columns of
// marts.fct_player_season; each has a percentile column `${key}_pct`.

export type MetricGroup = 'Shooting' | 'Creating' | 'Progression' | 'Defending' | 'Value';

export interface Metric {
  key: string;
  label: string;
  short: string;
  group: MetricGroup;
  decimals: number;
  unit?: '%';
  description: string;
}

export const METRICS: Metric[] = [
  {
    key: 'npxg_per90',
    label: 'Non-penalty xG',
    short: 'npxG',
    group: 'Shooting',
    decimals: 2,
    description: 'Expected goals from non-penalty shots per 90, from our own xG model.'
  },
  {
    key: 'non_penalty_goals_per90',
    label: 'Non-penalty goals',
    short: 'NP goals',
    group: 'Shooting',
    decimals: 2,
    description: 'Goals per 90, penalties left out.'
  },
  {
    key: 'shots_per90',
    label: 'Shots',
    short: 'Shots',
    group: 'Shooting',
    decimals: 2,
    description: 'Shots per 90, penalties included.'
  },
  {
    key: 'xa_per90',
    label: 'Expected assists',
    short: 'xA',
    group: 'Creating',
    decimals: 2,
    description: 'xG of the shots this player set up with a pass, per 90.'
  },
  {
    key: 'key_passes_per90',
    label: 'Key passes',
    short: 'Key passes',
    group: 'Creating',
    decimals: 2,
    description: 'Passes that led straight to a shot, per 90.'
  },
  {
    key: 'passes_into_box_per90',
    label: 'Passes into the box',
    short: 'Into box',
    group: 'Creating',
    decimals: 2,
    description: 'Completed passes from outside the penalty area into it, per 90.'
  },
  {
    key: 'crosses_per90',
    label: 'Crosses',
    short: 'Crosses',
    group: 'Creating',
    decimals: 2,
    description: 'Crosses attempted per 90.'
  },
  {
    key: 'progressive_passes_per90',
    label: 'Progressive passes',
    short: 'Prog. passes',
    group: 'Progression',
    decimals: 2,
    description:
      'Completed passes that move the ball at least 10 m closer to goal, or into the box, per 90.'
  },
  {
    key: 'progressive_carries_per90',
    label: 'Progressive carries',
    short: 'Prog. carries',
    group: 'Progression',
    decimals: 2,
    description: 'Carries that move the ball at least 10 m closer to goal, or into the box, per 90.'
  },
  {
    key: 'passes_into_final_third_per90',
    label: 'Passes into the final third',
    short: 'Final third',
    group: 'Progression',
    decimals: 2,
    description: 'Completed passes that end in the final third, per 90.'
  },
  {
    key: 'take_ons_completed_per90',
    label: 'Dribbles completed',
    short: 'Dribbles',
    group: 'Progression',
    decimals: 2,
    description: 'Successful take-ons per 90.'
  },
  {
    key: 'take_on_success_pct',
    label: 'Dribble success',
    short: 'Dribble %',
    group: 'Progression',
    decimals: 0,
    unit: '%',
    description: 'Share of take-ons that beat the defender.'
  },
  {
    key: 'pass_completion_pct',
    label: 'Pass completion',
    short: 'Pass %',
    group: 'Progression',
    decimals: 0,
    unit: '%',
    description: 'Share of passes that reached a teammate.'
  },
  {
    key: 'tackles_interceptions_per90',
    label: 'Tackles and interceptions',
    short: 'Tkl + Int',
    group: 'Defending',
    decimals: 2,
    description: 'Tackles plus interceptions per 90.'
  },
  {
    key: 'pressures_per90',
    label: 'Pressures',
    short: 'Pressures',
    group: 'Defending',
    decimals: 1,
    description: 'Times the player closed down an opponent on the ball, per 90.'
  },
  {
    key: 'ball_recoveries_per90',
    label: 'Ball recoveries',
    short: 'Recoveries',
    group: 'Defending',
    decimals: 2,
    description: 'Loose balls won back per 90.'
  },
  {
    key: 'aerial_duels_won_per90',
    label: 'Aerial duels won',
    short: 'Aerials won',
    group: 'Defending',
    decimals: 2,
    description: 'Headed duels won per 90.'
  },
  {
    key: 'aerial_win_pct',
    label: 'Aerial win rate',
    short: 'Aerial %',
    group: 'Defending',
    decimals: 0,
    unit: '%',
    description: 'Share of headed duels won.'
  },
  {
    key: 'vaep_per90',
    label: 'VAEP',
    short: 'VAEP',
    group: 'Value',
    decimals: 2,
    description:
      'How much the player\'s actions raised their team\'s chance of scoring and lowered the chance of conceding, per 90 (VAEP).'
  },
  {
    key: 'offensive_vaep_per90',
    label: 'Attacking VAEP',
    short: 'Att. VAEP',
    group: 'Value',
    decimals: 2,
    description: 'The attacking part of VAEP per 90: added chance of scoring.'
  },
  {
    key: 'defensive_vaep_per90',
    label: 'Defensive VAEP',
    short: 'Def. VAEP',
    group: 'Value',
    decimals: 2,
    description: 'The defending part of VAEP per 90: reduced chance of conceding.'
  },
  {
    key: 'xt_added_per90',
    label: 'Expected threat added',
    short: 'xT',
    group: 'Value',
    decimals: 2,
    description: 'How much the player\'s passes, carries and crosses moved the ball to more dangerous areas, per 90.'
  }
];

export const METRIC_KEYS = METRICS.map((m) => m.key);
export const METRIC_BY_KEY = Object.fromEntries(METRICS.map((m) => [m.key, m])) as Record<
  string,
  Metric
>;

/** Metrics shown in the search table before the user adds more. */
export const DEFAULT_SEARCH_METRICS = [
  'npxg_per90',
  'xa_per90',
  'progressive_passes_per90',
  'progressive_carries_per90',
  'take_ons_completed_per90',
  'tackles_interceptions_per90',
  'vaep_per90'
];

export const SCOUTING_POSITIONS = [
  'Goalkeeper',
  'Centre-back',
  'Full-back',
  'Central midfield',
  'Attacking midfield / winger',
  'Striker'
] as const;

export const POSITION_SHORT: Record<string, string> = {
  Goalkeeper: 'GK',
  'Centre-back': 'CB',
  'Full-back': 'FB',
  'Central midfield': 'CM',
  'Attacking midfield / winger': 'AM / W',
  Striker: 'ST'
};

/** "La Liga 2015/2016" -> "La Liga 2015/16". */
export function shortSeason(label: string): string {
  return label.replace(/(\d{4})\/\d{2}(\d{2})$/, '$1/$2');
}

export function formatMetric(metric: Metric, value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '–';
  const text = value.toFixed(metric.decimals);
  return metric.unit ? `${text}${metric.unit}` : text;
}
