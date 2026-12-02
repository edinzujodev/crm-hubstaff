"use client";

import { useState } from "react";
import { Tooltip } from "primereact/tooltip";
import { addDays, dueIn, eachDay, fmtMonth, fmtShortDay, isWeekend, monthBounds, shiftMonth, weekday } from "@/lib/days";
import { KIND_LABEL, KIND_TONE, type TimeOffKind } from "@/lib/leave-days";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
/** "10/12/26". */
const dmyShort = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;

export type UpcomingOff = { id: number; kind: TimeOffKind; startDate: string; endDate: string; halfDay: boolean; pending: boolean };

/**
 * A person's upcoming time off as a small month calendar (Monday to Friday), opening on the month of the next one.
 * Requests still waiting show with a dashed border.
 */
export function PersonUpcomingCalendar({ items, holidays, today }: { items: UpcomingOff[]; holidays: string[]; today: string }) {
  const thisMonth = today.slice(0, 7);
  const [month, setMonth] = useState(items[0] && items[0].startDate > today ? items[0].startDate.slice(0, 7) : thisMonth);
  const { first, last } = monthBounds(month);
  const from = addDays(first, -((weekday(first) + 6) % 7));
  const days = eachDay(from, last).filter((d) => !isWeekend(d));
  const offDays = new Set(holidays);
  const on = (d: string) => items.find((t) => t.startDate <= d && t.endDate >= d);
  // The next time off of any kind (or the one going on now).
  const next = items[0];
  const step = "flex h-6 w-6 cursor-pointer items-center justify-center rounded-md hover:bg-foreground/5 disabled:cursor-default disabled:opacity-40";

  return (
    <section className="card flex flex-col gap-3 p-5" aria-label="Upcoming time off">
      {/* PrimeReact tooltips for the days and the pill; a new one for each month, so it finds the new days. */}
      <Tooltip key={month} target=".person-up-tip" position="top" showDelay={100} />
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Upcoming</h2>
        <div className="flex items-center">
          <button type="button" className={step} disabled={month <= thisMonth} onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
            <i className="pi pi-chevron-left text-[10px]" aria-hidden />
          </button>
          <span className="w-28 text-center text-xs font-medium">{fmtMonth(month)}</span>
          <button type="button" className={step} onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">
            <i className="pi pi-chevron-right text-[10px]" aria-hidden />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-0.5 text-[11px]">
        {WEEKDAYS.map((d) => (
          <span key={d} className="text-center text-[10px] text-muted">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const other = d.slice(0, 7) !== month;
          const t = on(d);
          const holiday = offDays.has(d);
          const title = [
            fmtShortDay(d),
            holiday ? "public holiday" : "",
            t ? `${KIND_LABEL[t.kind]}${t.halfDay ? " (half day)" : ""}${t.pending ? " · waiting for approval" : ""}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <span
              key={d}
              data-pr-tooltip={title}
              className={`person-up-tip relative flex h-7 items-center justify-center rounded border tabular-nums ${other ? "invisible" : ""} ${
                t && !holiday
                  ? `${KIND_TONE[t.kind]} font-semibold ${t.pending ? "border-dashed border-current/50" : "border-transparent"}`
                  : holiday
                    ? "border-transparent bg-foreground/[0.04] text-muted"
                    : "border-border"
              } ${d < today ? "opacity-40" : ""} ${d === today ? "ring-1 ring-primary" : ""}`}
            >
              {Number(d.slice(8))}
              {holiday && <span className="text-muted">★</span>}
              {t?.halfDay && !holiday && <span className="absolute right-0.5 top-0 text-[8px]">½</span>}
            </span>
          );
        })}
      </div>
      {/* At the bottom of the card: the next time off as a pill in its kind's colour; a click shows its month. */}
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
        <span className="whitespace-nowrap text-muted">{next && next.startDate <= today ? "Off now" : "Next"}</span>
        {next ? (
          <button
            type="button"
            onClick={() => setMonth(next.startDate <= today ? thisMonth : next.startDate.slice(0, 7))}
            data-pr-tooltip={[
              next.startDate > today ? `Starts ${dueIn(next.startDate, today).toLowerCase()}` : "",
              next.pending ? "waiting for approval" : "",
              `click to show ${fmtMonth(next.startDate.slice(0, 7))}`,
            ]
              .filter(Boolean)
              .join(" · ")}
            className={`person-up-tip flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-medium tabular-nums hover:brightness-95 dark:hover:brightness-125 ${KIND_TONE[next.kind]} ${
              next.pending ? "border border-dashed border-current/50" : ""
            }`}
          >
            {KIND_LABEL[next.kind]}
            <span className="font-normal opacity-80">
              {next.startDate === next.endDate ? dmyShort(next.startDate) : `${dmyShort(next.startDate)} – ${dmyShort(next.endDate)}`}
            </span>
          </button>
        ) : (
          <span className="text-muted">Nothing planned</span>
        )}
      </div>
    </section>
  );
}
