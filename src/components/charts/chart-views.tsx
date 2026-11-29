"use client";

import { useState } from "react";

/**
 * One chart card that can show several views of the same numbers (by month, by year), picked with a small switch
 * on the right of the title. Every view is built on the server; this only shows one at a time.
 */
export function ChartViews({
  title,
  views,
}: {
  title: string;
  views: { key: string; label: string; sub: string; chart: React.ReactNode }[];
}) {
  const [active, setActive] = useState(0);
  const view = views[active];
  const tab = (on: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  return (
    <>
      <div className="-mx-5 flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 pb-4">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs text-muted">{view.sub}</p>
        </div>
        <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5" role="tablist" aria-label={`${title}: view`}>
          {views.map((v, i) => (
            <button key={v.key} type="button" role="tab" aria-selected={i === active} className={tab(i === active)} onClick={() => setActive(i)}>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="pt-4" role="tabpanel">
        {view.chart}
      </div>
    </>
  );
}
