import type { Metadata } from "next";
import { Suspense } from "react";
import { PipelineSkeleton, PipelineView } from "./pipeline-view";

export const metadata: Metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="caps text-4xl leading-none font-bold sm:text-5xl">Pipeline</h1>
        <p className="mt-3 max-w-[72ch] text-ink-2">
          How the data behind this app is built. Dagster loads three open data providers into Parquet, dbt models
          them in DuckDB, and every dbt test and load check runs as a Dagster asset check. This page reads the run
          history that Dagster records after each run.
        </p>
      </header>
      <Suspense fallback={<PipelineSkeleton />}>
        <PipelineView />
      </Suspense>
    </div>
  );
}
