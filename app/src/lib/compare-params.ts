export const MAX_COMPARE = 3;

const SLUG = /^[a-zA-Z0-9-]{3,120}$/;

/** Player-season slugs from `?p=..&p=..`: valid, unique, at most three, in order. */
export function parseCompareSlugs(raw: Record<string, string | string[] | undefined>): string[] {
  const values = raw.p == null ? [] : Array.isArray(raw.p) ? raw.p : [raw.p];
  return [...new Set(values.filter((v) => SLUG.test(v)))].slice(0, MAX_COMPARE);
}

export function compareHref(slugs: string[]): string {
  const params = new URLSearchParams();
  for (const s of slugs.slice(0, MAX_COMPARE)) params.append("p", s);
  const q = params.toString();
  return q ? `/compare?${q}` : "/compare";
}

export const PLAYER_COLORS = ["var(--p1)", "var(--p2)", "var(--p3)"] as const;
