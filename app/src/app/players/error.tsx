"use client";

import { RotateCw } from "lucide-react";
import { useEffect } from "react";

export default function PlayersError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <div className="max-w-[60ch] rounded border border-line bg-surface p-6">
        <h1 className="caps text-2xl font-bold">Couldn&apos;t load players</h1>
        <p className="mt-2 text-ink-2">
          The app reads the tables that <code className="text-ink">uv run fdp publish</code> writes to Postgres.
          Check that <code className="text-ink">DATABASE_URL</code> is set and the database is reachable, then try
          again.
        </p>
        <button
          type="button"
          onClick={retry}
          className="caps mt-5 inline-flex h-10 cursor-pointer items-center gap-2 rounded bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-[filter] duration-150 hover:brightness-110"
        >
          <RotateCw aria-hidden className="size-4" strokeWidth={1.8} />
          Try again
        </button>
      </div>
    </div>
  );
}
