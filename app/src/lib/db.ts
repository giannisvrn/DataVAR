import "server-only";

import postgres from "postgres";

// The app reads the `app` schema that `uv run fdp publish` writes to Postgres
// (Supabase in production, a local Postgres in development). It never sees the
// DuckDB warehouse itself.

const globalForDb = globalThis as unknown as { fdpSql?: postgres.Sql };

function connect(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Add it to app/.env.local (see env.example).");
  }
  return postgres(url, {
    max: 5,
    idle_timeout: 20,
    // Supabase's transaction pooler doesn't support prepared statements.
    prepare: false,
    // Counts are published as integer and measures as double precision, so
    // every number arrives as a JS number.
  });
}

/** The shared Postgres client, created on first use (so builds need no database). */
export function db(): postgres.Sql {
  globalForDb.fdpSql ??= connect();
  return globalForDb.fdpSql;
}

/** Lower case without accents, the same normalisation `fdp publish` stores in *_search. */
export function searchText(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Escape LIKE wildcards so a search for "100%" matches literally. */
export function likeEscape(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
