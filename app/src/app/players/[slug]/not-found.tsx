import Link from "next/link";

export default function PlayerNotFound() {
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-16 sm:px-6 lg:px-8">
      <div className="max-w-[60ch] rounded border border-line bg-surface p-6">
        <h1 className="caps text-2xl font-bold">Player not found</h1>
        <p className="mt-2 text-ink-2">
          This link doesn&apos;t match a player-season in the warehouse. It may come from an older build of the data.
        </p>
        <Link
          href="/players"
          className="caps mt-5 inline-flex h-10 items-center rounded bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-[filter] duration-150 hover:brightness-110"
        >
          Search players
        </Link>
      </div>
    </div>
  );
}
