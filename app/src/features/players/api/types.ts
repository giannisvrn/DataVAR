export interface PlayerFilters {
  page: number;
  limit: number;
  /** 'pool' = the percentile pool (four complete 2015/16 leagues), 'all', or a competition_season_key. */
  season: string;
  positions?: string[];
  minMinutes: number;
  search?: string;
  /** Only players at or above this percentile in `metric`. */
  metric?: string;
  minPercentile?: number;
  /** JSON of [{ id, desc }] from the table's sort state. */
  sort?: string;
}

export interface PlayerRow {
  player_season_key: string;
  player_key: string;
  display_name: string;
  team_name: string;
  competition: string;
  competition_season_key: string;
  scouting_position: string;
  minutes: number;
  matches: number;
  is_percentile_eligible: boolean;
  [metricOrPercentile: string]: string | number | boolean | null;
}

export interface PlayersResponse {
  rows: PlayerRow[];
  total: number;
}

export interface SeasonOption {
  key: string;
  label: string;
  provider: string;
  in_pool: boolean;
}
