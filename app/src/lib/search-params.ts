import { MINUTE_OPTIONS, POSITIONS, SEARCH_METRICS } from "@/lib/metrics";

export const SORT_KEYS = ["name", "minutes", ...SEARCH_METRICS.map((m) => m.key)] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

export type SearchFilters = {
  q: string;
  comp: string;
  pos: string;
  min: number;
  sort: SortKey;
  dir: SortDir;
  page: number;
};

export const DEFAULT_FILTERS: SearchFilters = {
  q: "",
  comp: "",
  pos: "",
  min: 900,
  sort: "vaep_per90",
  dir: "desc",
  page: 1,
};

export const PAGE_SIZE = 50;

type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Read filters from the URL, falling back to defaults for anything missing or invalid. */
export function parseFilters(raw: RawParams): SearchFilters {
  // An absent value must fall back to the default, not to Number("") === 0.
  const min = first(raw.min) === "" ? NaN : Number(first(raw.min));
  const page = Number(first(raw.page));
  const sort = first(raw.sort) as SortKey;
  const dir = first(raw.dir);
  const pos = first(raw.pos);
  return {
    q: first(raw.q).trim().slice(0, 80),
    comp: first(raw.comp).slice(0, 80),
    pos: POSITIONS.some((p) => p.value === pos) ? pos : "",
    min: (MINUTE_OPTIONS as readonly number[]).includes(min) ? min : DEFAULT_FILTERS.min,
    sort: SORT_KEYS.includes(sort) ? sort : DEFAULT_FILTERS.sort,
    dir: dir === "asc" || dir === "desc" ? dir : DEFAULT_FILTERS.dir,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Build a query string with only the values that differ from the defaults. */
export function toQueryString(filters: SearchFilters): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(DEFAULT_FILTERS) as (keyof SearchFilters)[]) {
    if (filters[key] !== DEFAULT_FILTERS[key]) params.set(key, String(filters[key]));
  }
  const s = params.toString();
  return s ? `?${s}` : "";
}
