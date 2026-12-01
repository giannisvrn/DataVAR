import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Suspense } from "react";
import { getMatch } from "@/lib/matches";
import { MatchSkeleton, MatchView } from "./match-view";

export async function generateMetadata({ params }: PageProps<"/matches/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const m = await getMatch(slug);
  return { title: m ? `${m.label}, ${m.competition}` : "Match not found" };
}

export default function MatchPage({ params }: PageProps<"/matches/[slug]">) {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
      <Link
        href="/matches"
        className="caps -ml-2 inline-flex h-9 items-center gap-1 rounded px-2 text-[13px] font-semibold text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
      >
        <ChevronLeft aria-hidden className="size-4" strokeWidth={1.8} />
        Matches
      </Link>
      <Suspense fallback={<MatchSkeleton />}>
        <MatchView params={params} />
      </Suspense>
    </div>
  );
}
