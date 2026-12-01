"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

type Props = { href: string; children: React.ReactNode };

/** Sidebar link. The current URL is runtime data under Cache Components, so the
 *  active state streams in behind Suspense and the static shell renders plain links. */
export function NavLink(props: Props) {
  return (
    <Suspense fallback={<Item {...props} active={false} />}>
      <ActiveNavLink {...props} />
    </Suspense>
  );
}

function ActiveNavLink(props: Props) {
  const pathname = usePathname();
  return <Item {...props} active={pathname === props.href || pathname.startsWith(`${props.href}/`)} />;
}

function Item({ href, children, active }: Props & { active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className="caps flex h-10 items-center gap-2.5 rounded px-2.5 text-[14.5px] font-semibold text-side-ink transition-colors duration-150 hover:bg-side-hover hover:text-white aria-[current=page]:bg-side-hover aria-[current=page]:text-white aria-[current=page]:shadow-[inset_3px_0_0_var(--accent)]"
    >
      {children}
    </Link>
  );
}
