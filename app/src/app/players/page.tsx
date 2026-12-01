import type { Metadata } from "next";
import { Suspense } from "react";
import { PlayerSearch, SearchSkeleton } from "./player-search";

export const metadata: Metadata = { title: "Player search" };

export default function PlayersPage({ searchParams }: PageProps<"/players">) {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="caps text-4xl leading-none font-bold sm:text-5xl">Player search</h1>
        <p className="mt-3 max-w-[70ch] text-ink-2">
          Every player-season in the warehouse with per-90 numbers. Percentiles compare a player with
          others in the same position across the four big 2015/16 leagues, for players with 900 or
          more minutes.
        </p>
      </header>
      <Suspense fallback={<SearchSkeleton />}>
        <PlayerSearch searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
