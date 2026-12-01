import { METRICS, MINUTE_OPTIONS, POSITIONS, type MetricKey } from "@/lib/metrics";

const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];

export const SORT_KEYS = ["name", "minutes", ...METRIC_KEYS] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/** "Percentile at least" or "per-90 value at least" on one metric. */
export type MetricFilter = { key: MetricKey; mode: "pct" | "value"; min: number };

export const MAX_METRIC_FILTERS = 3;
export const PCT_PRESETS = [50, 75, 90, 95] as const;

export type SearchFilters = {
  q: string;
  comp: string;
  pos: string;
  min: number;
  metrics: MetricFilter[];
  sort: SortKey;
  dir: SortDir;
  page: number;
};

export const DEFAULT_FILTERS: SearchFilters = {
  q: "",
  comp: "",
  pos: "",
  min: 900,
  metrics: [],
  sort: "vaep_per90",
  dir: "desc",
  page: 1,
};

export const PAGE_SIZE = 50;

type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const all = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** `key:p90` (percentile at least 90) or `key:v0.25` (per 90 at least 0.25). */
export function encodeMetricFilter(m: MetricFilter): string {
  return `${m.key}:${m.mode === "pct" ? "p" : "v"}${m.min}`;
}

function decodeMetricFilter(raw: string): MetricFilter | null {
  const match = /^([a-z0-9_]+):([pv])(-?\d+(?:\.\d+)?)$/.exec(raw);
  if (!match) return null;
  const [, key, mode, num] = match;
  if (!METRIC_KEYS.includes(key as MetricKey)) return null;
  const min = Number(num);
  if (!Number.isFinite(min)) return null;
  if (mode === "p") return min >= 1 && min <= 99 && Number.isInteger(min) ? { key: key as MetricKey, mode: "pct", min } : null;
  return Math.abs(min) <= 1000 ? { key: key as MetricKey, mode: "value", min } : null;
}

/** Read filters from the URL, falling back to defaults for anything missing or invalid. */
export function parseFilters(raw: RawParams): SearchFilters {
  // An absent value must fall back to the default, not to Number("") === 0.
  const min = first(raw.min) === "" ? NaN : Number(first(raw.min));
  const page = Number(first(raw.page));
  const sort = first(raw.sort) as SortKey;
  const dir = first(raw.dir);
  const pos = first(raw.pos);

  // One filter per metric; the last one in the URL wins.
  const byKey = new Map<MetricKey, MetricFilter>();
  for (const m of all(raw.m).map(decodeMetricFilter)) if (m) byKey.set(m.key, m);

  return {
    q: first(raw.q).trim().slice(0, 80),
    comp: first(raw.comp).slice(0, 80),
    pos: POSITIONS.some((p) => p.value === pos) ? pos : "",
    min: (MINUTE_OPTIONS as readonly number[]).includes(min) ? min : DEFAULT_FILTERS.min,
    metrics: [...byKey.values()].slice(0, MAX_METRIC_FILTERS),
    sort: SORT_KEYS.includes(sort) ? sort : DEFAULT_FILTERS.sort,
    dir: dir === "asc" || dir === "desc" ? dir : DEFAULT_FILTERS.dir,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Build a query string with only the values that differ from the defaults. */
export function toQueryString(filters: SearchFilters): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(DEFAULT_FILTERS) as (keyof SearchFilters)[]) {
    if (key === "metrics") {
      for (const m of filters.metrics) params.append("m", encodeMetricFilter(m));
    } else if (filters[key] !== DEFAULT_FILTERS[key]) {
      params.set(key, String(filters[key]));
    }
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}
