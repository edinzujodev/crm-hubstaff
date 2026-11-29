import { fmtDays, fmtLongDay } from "@/lib/days";
import { KIND_LABEL, type TimeOffKind } from "@/lib/leave-days";
import type { Balance } from "@/lib/time-off";

export const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const dayWord = (n: number) => (n === 1 ? "day" : "days");

const OTHER_KINDS = ["personal", "religious", "unpaid"] as const satisfies TimeOffKind[];

/**
 * One box: a dot and a name, the number, and one short line under it. Every box has the same parts in the same
 * sizes so the row reads at a glance.
 */
function Box({
  dot,
  label,
  value,
  of,
  unit,
  children,
}: {
  dot: string;
  label: string;
  value: number;
  of?: number;
  unit?: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="card flex flex-col gap-1 px-4 py-3.5" aria-label={label}>
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden />
        {label}
      </h3>
      <p className="flex items-baseline gap-1">
        <span className="text-2xl font-semibold tabular-nums">{fmtNum(value)}</span>
        {of !== undefined && <span className="text-base font-medium text-muted tabular-nums">/ {fmtNum(of)}</span>}
        {unit && <span className="ml-0.5 text-sm text-muted">{unit}</span>}
      </p>
      {children && <div className="text-xs text-muted">{children}</div>}
    </section>
  );
}

/**
 * This year at a glance, as four boxes: all days off, vacation left of the year's total, sick days, and the other
 * absences (personal, religious, unpaid). `taken` holds the approved days of each kind this year. `sickNote`: the
 * line under the sick days (HR's page about a person says how often and whether the sick notes are in).
 */
export function LeaveTiles({
  b,
  taken,
  today,
  sickNote,
}: {
  b: Balance;
  taken: Record<TimeOffKind, number>;
  today: string;
  sickNote?: React.ReactNode;
}) {
  const total = b.allowance + b.carriedOver - b.expired;
  const left = Math.max(0, b.left);
  const other = OTHER_KINDS.reduce((n, k) => n + taken[k], 0);
  const all = taken.vacation + taken.sick + other;
  const carryWarn = b.carriedOver > 0 && !b.expired && today <= b.carryOverUntil;
  const otherParts = OTHER_KINDS.filter((k) => taken[k]).map((k) => `${fmtNum(taken[k])} ${KIND_LABEL[k].toLowerCase()}`);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <Box dot="bg-foreground/40" label="Total" value={all} unit={dayWord(all)}>
        Off in {b.year}
      </Box>
      <Box dot="bg-sky-500" label="Vacation" value={b.used} of={total} unit={`${dayWord(total)} taken`}>
        <span className="flex flex-wrap gap-x-1.5">
          <span>
            <span className="font-medium text-foreground tabular-nums">{fmtNum(left)}</span> left
          </span>
          {b.pending > 0 && <span>· {fmtNum(b.pending)} waiting</span>}
        </span>
        {carryWarn && (
          <span className="mt-0.5 block text-amber-700 dark:text-amber-400" title={`Carried over from ${b.year - 1}`}>
            {fmtDays(b.carriedOver)} to use by {fmtLongDay(b.carryOverUntil)}
          </span>
        )}
      </Box>
      <Box dot="bg-rose-500" label="Sick" value={taken.sick} unit={dayWord(taken.sick)}>
        {sickNote ?? `In ${b.year}`}
      </Box>
      <Box dot="bg-violet-500" label="Other absences" value={other} unit={dayWord(other)}>
        {otherParts.length ? otherParts.join(" · ") : "Personal, religious, unpaid"}
      </Box>
    </div>
  );
}
