import type { Metadata } from "next";
import { Suspense } from "react";
import { CompareSkeleton, CompareView } from "./compare-view";

export const metadata: Metadata = { title: "Compare players" };

export default function ComparePage({ searchParams }: PageProps<"/compare">) {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="caps text-4xl leading-none font-bold sm:text-5xl">Compare</h1>
        <p className="mt-3 max-w-[70ch] text-ink-2">
          Put up to three player-seasons side by side. Percentiles rank each player within their own position, so
          a striker and a winger can be compared on the same scale.
        </p>
      </header>
      <Suspense fallback={<CompareSkeleton />}>
        <CompareView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
