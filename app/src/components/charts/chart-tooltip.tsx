"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/cn";

type Tip = { text: string; x: number; y: number };

/** Shows the `data-tip` text of whichever mark is under the pointer (or focused).
 *  Charts stay server-rendered; only this wrapper runs in the browser. */
export function ChartTooltip({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);

  const show = (target: EventTarget | null) => {
    const el = (target as Element | null)?.closest?.("[data-tip]");
    const box = ref.current;
    if (!el || !box) return setTip(null);
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    // Keep the tooltip (about 180 px wide at most) inside the chart's own box.
    const x = Math.min(Math.max(r.left + r.width / 2 - b.left, 90), Math.max(90, b.width - 90));
    setTip({ text: el.getAttribute("data-tip") ?? "", x, y: r.top - b.top });
  };

  return (
    <div
      ref={ref}
      className={cn("relative", className)}
      onPointerOver={(e) => show(e.target)}
      onPointerLeave={() => setTip(null)}
      onFocus={(e) => show(e.target)}
      onBlur={() => setTip(null)}
    >
      {children}
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "pointer-events-none absolute z-20 max-w-[260px] -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded bg-ink px-2.5 py-1.5 text-xs leading-snug text-bg shadow-lg transition-opacity duration-100",
          tip ? "opacity-100" : "opacity-0",
        )}
        style={{
          left: tip?.x ?? 0,
          top: tip?.y ?? 0,
        }}
      >
        {tip?.text}
      </div>
    </div>
  );
}
