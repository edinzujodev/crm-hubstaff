"use client";

import { Skeleton } from "primereact/skeleton";

/** Grey rows that stand in for a table while it loads. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton shape="circle" size="1.75rem" />
          <Skeleton width="28%" height="1rem" />
          <Skeleton width="14%" height="1rem" />
          <Skeleton width="14%" height="1rem" />
          <Skeleton className="ml-auto" width="10%" height="1rem" />
        </div>
      ))}
    </div>
  );
}

/**
 * Grey stand-ins for the page buttons above a TabCard. They use the real button classes around the real labels
 * (kept invisible), so the row is exactly as tall and as wide as the buttons that replace it.
 */
export function ActionsSkeleton({ labels, align = "end" }: { labels: string[]; align?: "start" | "end" }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${align === "start" ? "justify-start" : "justify-end"}`} aria-hidden>
      {labels.map((label) => (
        <span key={label} className="p-button p-component relative gap-2 !border-transparent !bg-transparent">
          <i className="pi pi-plus invisible text-sm" />
          <span className="invisible">{label}</span>
          <Skeleton className="!absolute inset-0" width="100%" height="100%" />
        </span>
      ))}
    </div>
  );
}

/**
 * A list page while it loads: the tab row and a table inside the white box. Pass `actions` (the labels of the
 * buttons the page shows above the box) so the box doesn't jump down when they appear.
 */
export function ListSkeleton({ rows = 6, actions }: { rows?: number; actions?: string[] }) {
  const box = (
    <div className="card overflow-hidden" role="status" aria-label="Loading">
      <div className="mx-4 flex gap-6 border-b border-border pb-3 pt-4">
        {[7, 8, 7, 8].map((w, i) => (
          <Skeleton key={i} width={`${w}rem`} height="1.5rem" />
        ))}
      </div>
      <div className="flex items-center justify-between px-4 pt-4">
        <Skeleton width="16rem" height="2.2rem" />
        <Skeleton width="8rem" height="2.2rem" />
      </div>
      <TableSkeleton rows={rows} />
    </div>
  );
  if (!actions?.length) return box;
  return (
    <div className="space-y-3">
      <ActionsSkeleton labels={actions} />
      {box}
    </div>
  );
}

/** A detail page while it loads: header card, facts strip and a tabbed box. */
export function DetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <Skeleton width="5.5rem" height="2.2rem" />
      <div className="card flex items-center justify-between gap-4 p-4">
        <div className="space-y-2">
          <Skeleton width="14rem" height="1.5rem" />
          <Skeleton width="9rem" height="1rem" />
        </div>
        <Skeleton width="8rem" height="2rem" />
      </div>
      <div className="card grid grid-cols-2 gap-4 p-4 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton shape="circle" size="2.25rem" />
            <div className="space-y-1.5">
              <Skeleton width="4rem" height="0.7rem" />
              <Skeleton width="7rem" height="0.9rem" />
            </div>
          </div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="mx-4 flex gap-6 border-b border-border pb-3 pt-4">
          {[7, 6, 6].map((w, i) => (
            <Skeleton key={i} width={`${w}rem`} height="1.5rem" />
          ))}
        </div>
        <TableSkeleton rows={4} />
      </div>
    </div>
  );
}

/** The dashboard while it loads: a grid of widget cards. */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid gap-4 md:grid-cols-2">
      <h1 className="sr-only">Dashboard</h1>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="card space-y-3 p-4">
          <Skeleton width="10rem" height="1.25rem" />
          <Skeleton height="6rem" />
          <Skeleton width="60%" height="1rem" />
        </div>
      ))}
    </div>
  );
}

/** The side menu while the person's role loads. */
export function NavSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-2">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} height="2.4rem" className="!bg-foreground/10" />
      ))}
    </div>
  );
}

/** The profile button at the bottom of the side menu. */
export function ProfileSkeleton() {
  return <Skeleton width="100%" height="2.75rem" borderRadius="9999px" className="!bg-foreground/10" />;
}

/** A sign-in box while it loads. */
export function FormSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="space-y-3">
      <Skeleton height="2.5rem" />
      <Skeleton height="2.5rem" />
    </div>
  );
}

/**
 * Profile → Time off while it loads: the request button, the three leave tiles and the requests box, built from the
 * same classes as the real page so nothing moves when it arrives.
 */
export function TimeOffSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <ActionsSkeleton labels={["Add request"]} />
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card flex items-center gap-4 p-4 sm:flex-col sm:items-start sm:p-5">
            <Skeleton shape="circle" size="4rem" className="shrink-0" />
            <div className="min-w-0 flex-1 space-y-0.5 sm:w-full">
              <div className="flex h-6 items-center">
                <Skeleton width="6rem" height="1rem" />
              </div>
              {[10, 8].map((w) => (
                <div key={w} className="flex h-4 items-center">
                  <Skeleton width={`${w}rem`} height="0.65rem" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="card overflow-hidden p-5 pb-0">
        <div className="-mx-5 border-b border-border px-5 pb-4">
          <div className="flex h-6 items-center">
            <Skeleton width="7rem" height="1rem" />
          </div>
        </div>
        <div className="-mx-5 divide-y divide-border">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="grid grid-cols-2 items-center gap-x-4 gap-y-3 px-5 py-4 sm:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))_8.5rem]">
              {[7, 4, 6, 6].map((w, j) => (
                <div key={j}>
                  <div className="flex h-4 items-center">
                    <Skeleton width="4rem" height="0.6rem" />
                  </div>
                  <div className="flex h-5 items-center">
                    <Skeleton width={`${w}rem`} height="0.8rem" />
                  </div>
                </div>
              ))}
              <div className="col-span-2 flex items-center sm:col-span-1 sm:justify-end">
                <Skeleton width="6rem" height="1.5rem" borderRadius="9999px" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The Calendar page while it loads: the same card, header, Monday-to-Friday month grid and legend bar as the real
 * one (filling the screen on tablets and up), with grey stand-ins for the entries.
 */
export function CalendarSkeleton() {
  // A few cells get one or two entries, so it reads as a calendar rather than an empty grid.
  const entries = (n: number) => (n % 7 === 1 ? 2 : n % 4 === 2 ? 1 : 0);
  return (
    <section role="status" aria-label="Loading" className="card overflow-hidden md:flex md:h-[calc(100dvh-6.5rem)] md:min-h-[28rem] md:flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Skeleton width="10.5rem" height="1.9rem" borderRadius="0.5rem" />
          <Skeleton width="9.5rem" height="1.9rem" borderRadius="0.5rem" />
        </div>
        <Skeleton width="13rem" height="2rem" borderRadius="0.5rem" />
      </div>
      <div className="hidden md:flex md:min-h-0 md:flex-1 md:flex-col">
        <div className="grid shrink-0 grid-cols-5 border-b border-border text-xs font-medium text-muted">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((w) => (
            <div key={w} className="px-2 py-1.5">
              {w}
            </div>
          ))}
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-5">
          {Array.from({ length: 25 }, (_, n) => (
            <div key={n} className="flex min-h-0 flex-col gap-1 overflow-hidden border-b border-r border-border p-1 [&:nth-child(5n)]:border-r-0">
              <Skeleton width="1.25rem" height="0.9rem" className="ml-1 mt-0.5" />
              {Array.from({ length: entries(n) }, (_, k) => (
                <Skeleton key={k} width={k ? "60%" : "85%"} height="1rem" />
              ))}
            </div>
          ))}
        </div>
      </div>
      {/* Phones: the list of days. */}
      <div className="divide-y divide-border md:hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex gap-3 px-4 py-3">
            <Skeleton width="2.5rem" height="2.5rem" />
            <div className="flex-1 space-y-1.5">
              <Skeleton width="70%" height="1rem" />
              <Skeleton width="45%" height="1rem" />
            </div>
          </div>
        ))}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-3">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} width={`${4 + (i % 4) * 1.25}rem`} height="0.75rem" />
        ))}
      </div>
    </section>
  );
}
