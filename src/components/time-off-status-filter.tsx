import Link from "next/link";
import type { TimeOffStatus } from "@/lib/leave-days";

/** The time-off status filters, as on HR → Requests. "waiting" is only offered where requests can be decided in place. */
export const STATUS_FILTERS = [
  { key: "waiting", label: "Waiting", statuses: ["pending"] },
  { key: "active", label: "Active", statuses: ["approved"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
  { key: "withdrawn", label: "Withdrawn", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: ["pending", "approved", "rejected", "cancelled"] },
] as const satisfies readonly { key: string; label: string; statuses: readonly TimeOffStatus[] }[];

export type StatusFilterKey = (typeof STATUS_FILTERS)[number]["key"];

/** Whether a time off with this status shows under the filter. */
export const matchesFilter = (key: StatusFilterKey, status: TimeOffStatus) =>
  (STATUS_FILTERS.find((f) => f.key === key)!.statuses as readonly string[]).includes(status);

/** How many of `rows` each of `keys` shows. */
export function filterCounts(keys: readonly StatusFilterKey[], rows: { status: TimeOffStatus }[]) {
  return Object.fromEntries(keys.map((k) => [k, rows.filter((r) => matchesFilter(k, r.status)).length])) as Record<StatusFilterKey, number>;
}

/** The segmented status control with a count per filter. `href` gives each filter's link. */
export function StatusFilter({
  keys,
  active,
  counts,
  href,
}: {
  keys: readonly StatusFilterKey[];
  active: StatusFilterKey;
  counts: Record<StatusFilterKey, number>;
  href: (key: StatusFilterKey) => string;
}) {
  const tab = (on: boolean) =>
    `flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  return (
    <nav className="flex w-fit flex-wrap items-center gap-0.5 rounded-lg border border-border p-0.5" aria-label="Show time off">
      {STATUS_FILTERS.filter((f) => keys.includes(f.key)).map((f) => (
        <Link
          key={f.key}
          href={href(f.key)}
          className={tab(f.key === active)}
          aria-current={f.key === active ? "page" : undefined}
          scroll={false}
        >
          {f.label}
          <span className="tabular-nums opacity-60">{counts[f.key]}</span>
        </Link>
      ))}
    </nav>
  );
}
