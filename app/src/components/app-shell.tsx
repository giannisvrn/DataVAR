import { Activity, CalendarDays, Columns2, Crosshair, Users, Video } from "lucide-react";
import Link from "next/link";
import { NavLink } from "@/components/nav-link";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV = [
  { href: "/players", label: "Players", icon: Users, ready: true },
  { href: "/compare", label: "Compare", icon: Columns2, ready: true },
  { href: "/xg", label: "xG playground", icon: Crosshair, ready: true },
  { href: "/matches", label: "Matches", icon: CalendarDays, ready: false },
  { href: "/cv-lab", label: "CV lab", icon: Video, ready: false },
  { href: "/pipeline", label: "Pipeline", icon: Activity, ready: true },
] as const;

function BrandMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden className="size-6 text-accent">
      <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
      <path d="M12 4.5v15" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[224px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded bg-accent px-3 py-2 text-accent-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 z-40 bg-side text-side-ink lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-side-line">
        <div className="flex items-center gap-2 border-b border-side-line px-3 py-2 lg:block lg:border-0 lg:px-3 lg:pt-5 lg:pb-0">
          <Link
            href="/players"
            aria-label="DataVAR home"
            className="font-display flex shrink-0 items-center gap-2 rounded px-1.5 py-1 text-[21px] leading-none font-bold tracking-[0.01em] text-white lg:mb-5"
          >
            <BrandMark />
            <span aria-hidden>
              Data<span className="text-accent">VAR</span>
            </span>
          </Link>

          <nav aria-label="Main" className="-mx-1 min-w-0 flex-1 overflow-x-auto px-1 lg:mx-0 lg:overflow-visible lg:px-0">
            <ul className="flex gap-1 lg:flex-col">
              {NAV.map(({ href, label, icon: Icon, ready }) => (
                <li key={href} className="shrink-0">
                  {ready ? (
                    <NavLink href={href}>
                      <Icon aria-hidden className="size-4" strokeWidth={1.8} />
                      {label}
                    </NavLink>
                  ) : (
                    <span
                      aria-disabled="true"
                      title="Not built yet"
                      className="caps flex h-10 cursor-default items-center gap-2.5 rounded px-2.5 text-[14.5px] font-semibold text-side-ink/60"
                    >
                      <Icon aria-hidden className="size-4" strokeWidth={1.8} />
                      {label}
                      <span className="ml-auto rounded-sm border border-side-line px-1.5 text-[10.5px] tracking-[0.08em] text-side-ink/80">
                        Soon
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </nav>

          <div className="shrink-0 lg:hidden">
            <ThemeToggle compact />
          </div>
        </div>

        <div className="mt-auto hidden px-3 pb-4 lg:block">
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {children}
        </main>
        <footer className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t border-line px-4 py-4 text-xs text-ink-3 sm:px-6 lg:px-8">
          <p>
            Event data from{" "}
            <a className="text-ink-2 underline-offset-2 hover:underline" href="https://github.com/statsbomb/open-data" target="_blank" rel="noreferrer">
              StatsBomb open data
            </a>
            . Tracking data from{" "}
            <a className="text-ink-2 underline-offset-2 hover:underline" href="https://github.com/SkillCorner/opendata" target="_blank" rel="noreferrer">
              SkillCorner open data
            </a>{" "}
            and{" "}
            <a className="text-ink-2 underline-offset-2 hover:underline" href="https://github.com/metrica-sports/sample-data" target="_blank" rel="noreferrer">
              Metrica Sports
            </a>
            .
          </p>
          <p>xG, xT and VAEP are this project&apos;s own models.</p>
        </footer>
      </div>
    </div>
  );
}
