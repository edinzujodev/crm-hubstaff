"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "@/components/modal";
import { EventForm, type EventData, type EventTeamOption } from "@/components/event-form";
import { HolidayForm, UnblockButton, type HolidayEdit } from "@/components/holiday-actions";
import { addDays, fmtRange, fmtShortDay, isWeekend, weekday } from "@/lib/days";
import { ORDER, TYPE_ICON, TYPE_TONE } from "@/lib/calendar-tones";

export type CalendarItem = {
  key: string;
  type: "holiday" | "religious" | "us-holiday" | "blocked" | "birthday" | "anniversary" | "event" | "google" | "time-off";
  start: string;
  end: string;
  title: string;
  /** Lines shown when the item is opened. */
  details?: string[];
  /** A repeating event: gets a small repeat mark. */
  repeats?: boolean;
  /** Pending time off: shown faded. */
  tentative?: boolean;
  /** Extra classes for the chip (time-off kinds have their own colours). */
  tone?: string;
  /** An icon in place of the type's (time-off kinds have their own). */
  icon?: string;
  /** Events: who they are for, the whole company or a team (with its name). */
  audience?: { team: boolean; label: string };
  /** Its entry in the legend filters, when not its type (time off goes by kind: "vacation", "sick", "away"...). */
  group?: string;
  /** Set when the signed-in person may edit this event. */
  event?: EventData;
  /** Set when the signed-in person may edit this holiday (super admins). */
  holiday?: HolidayEdit;
  /** Set on blocked days when the signed-in person may unblock them (super admins). */
  blockId?: number;
};

/** Who an event is for, as a small tag: "Everyone", or the team's name. */
function Audience({ audience }: { audience: NonNullable<CalendarItem["audience"]> }) {
  return (
    <span
      className="ml-auto inline-flex min-w-0 max-w-[55%] shrink-0 items-center gap-0.5 rounded bg-current/15 px-1 text-[9px] font-medium leading-3.5"
      title={audience.team ? `For the team ${audience.label}` : "For everyone"}
    >
      <i className={`pi ${audience.team ? "pi-users" : "pi-globe"} shrink-0 text-[8px]`} aria-hidden />
      <span className="truncate">{audience.label}</span>
    </span>
  );
}

/** A legend entry that can be clicked to hide (or show again) what it stands for. */
export type LegendFilter = { group: string; tone: string; label: string };
const groupOf = (i: CalendarItem) => i.group ?? i.type;
const HIDDEN_KEY = "calendar_hidden";

/** The legend as toggles: a click hides that kind of entry on the calendar, another click shows it again. Remembered in this browser. */
function useHiddenGroups() {
  const [hidden, setHidden] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after mount, so the server render matches
      if (Array.isArray(saved)) setHidden(saved.filter((g) => typeof g === "string"));
    } catch {}
  }, []);
  const toggle = (group: string) =>
    setHidden((h) => {
      const next = h.includes(group) ? h.filter((g) => g !== group) : [...h, group];
      try {
        localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  const showAll = () => {
    setHidden([]);
    try {
      localStorage.removeItem(HIDDEN_KEY);
    } catch {}
  };
  return { hidden, toggle, showAll };
}

function FilterLegend({ filters, hidden, toggle, showAll }: { filters: LegendFilter[]; hidden: string[]; toggle: (g: string) => void; showAll: () => void }) {
  const anyHidden = filters.some((f) => hidden.includes(f.group));
  return (
    <>
      {filters.map((f) => {
        const off = hidden.includes(f.group);
        return (
          <button
            key={f.group}
            type="button"
            onClick={() => toggle(f.group)}
            aria-pressed={!off}
            title={off ? `Show ${f.label.toLowerCase()}` : `Hide ${f.label.toLowerCase()}`}
            className={`-mx-1.5 -my-1 flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-foreground/5 hover:text-foreground ${off ? "line-through opacity-50" : ""}`}
          >
            <span className={`h-2.5 w-2.5 rounded-sm ${off ? "border border-current bg-transparent" : f.tone}`} aria-hidden />
            {f.label}
          </button>
        );
      })}
      {anyHidden && (
        <button type="button" onClick={showAll} className="ml-auto cursor-pointer font-medium text-primary hover:underline">
          Show all
        </button>
      )}
    </>
  );
}

/** Working days only: the calendars leave out Saturdays and Sundays. */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

function Chip({ item, onOpen }: { item: CalendarItem; onOpen: (i: CalendarItem) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      title={item.title}
      className={`flex w-full cursor-pointer items-center gap-1 truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium leading-4 hover:brightness-95 ${
        item.tone ?? TYPE_TONE[item.type]
      } ${item.tentative ? "border border-dashed border-current opacity-60" : ""}`}
    >
      <i className={`pi ${item.icon ?? TYPE_ICON[item.type]} shrink-0 text-[9px]`} aria-hidden />
      <span className="truncate">{item.title}</span>
      {item.audience && <Audience audience={item.audience} />}
      {item.repeats && <i className={`pi pi-replay shrink-0 text-[8px] opacity-70 ${item.audience ? "" : "ml-auto"}`} aria-label="Repeats" />}
    </button>
  );
}

/**
 * The HR month calendar: holidays, events, birthdays and work anniversaries (who is away is on Time off). On phones the month turns
 * into a list of the days that have something on them.
 */
export function HrCalendar({
  month,
  first,
  last,
  today,
  items: allItems,
  eventTeams,
  legend,
  filters,
  perCell = 2,
  view = "month",
  fill = false,
}: {
  /** Fill the height it is given (tablets and up): month rows share it, and the hours squeeze or stretch to fit. */
  fill?: boolean;
  /** "yyyy-mm" */
  month: string;
  /** Month: the weeks of `month`. Week: `first` to `last` (Monday to Friday). Day: just `first`, in detail. */
  view?: "month" | "week" | "day";
  first: string;
  last: string;
  today: string;
  items: CalendarItem[];
  /** Where the person may add events; empty when they can't add any. */
  eventTeams: EventTeamOption[];
  legend?: React.ReactNode;
  /** In place of `legend`: a legend whose entries hide or show their kind of entry when clicked. */
  filters?: LegendFilter[];
  /** How many things a day shows before "+N more". */
  perCell?: number;
}) {
  const MAX_IN_CELL = perCell;
  const { hidden, toggle, showAll } = useHiddenGroups();
  const items = filters ? allItems.filter((i) => !hidden.includes(groupOf(i))) : allItems;
  const legendRow = (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-4 py-3 text-xs text-muted">
      {filters ? <FilterLegend filters={filters} hidden={hidden} toggle={toggle} showAll={showAll} /> : legend}
    </div>
  );
  const [open, setOpen] = useState<CalendarItem | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  // Everything on a day with more than fits in its cell.
  const [more, setMore] = useState<{
    day: string;
    items: CalendarItem[];
  } | null>(null);
  const close = useCallback(() => {
    setOpen(null);
    setAdding(null);
    setMore(null);
  }, []);
  const openItem = useCallback((i: CalendarItem) => {
    setMore(null);
    setOpen(i);
  }, []);
  const canAdd = eventTeams.length > 0;

  // The grid runs Monday to Friday (weekends left out): for a month from the week of the 1st to the week of the
  // last day, for a week its five working days.
  const gridStart = view === "month" ? addDays(first, -((weekday(first) + 6) % 7)) : first;
  const gridEnd = view === "month" ? addDays(last, (7 - weekday(last)) % 7) : last;
  const days: string[] = [];
  for (let d = gridStart; d <= gridEnd; d = addDays(d, 1)) if (!isWeekend(d)) days.push(d);
  const on = (day: string) =>
    items.filter((i) => i.start <= day && i.end >= day).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.title.localeCompare(b.title));
  const inMonth = (d: string) => view !== "month" || d.slice(0, 7) === month;
  const week = view === "week";
  // Filling the screen, a day holds as many chips as its height allows; the rest go under "+N more".
  const gridRef = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(MAX_IN_CELL);
  const weeks = Math.ceil(days.length / 5);
  useEffect(() => {
    const el = gridRef.current;
    if (!fill || !el) return;
    const measure = () => {
      // Each row: the day number line, then chips of 20px each ("+N more" takes the place of one).
      const rowHeight = el.clientHeight / weeks;
      setFits(Math.max(1, Math.floor((rowHeight - 30) / 20)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill, weeks]);
  const cap = fill ? fits : MAX_IN_CELL;
  const limit = week ? Infinity : cap;

  if (view === "day") {
    return (
      <div className={fill ? "flex min-h-0 flex-1 flex-col" : undefined}>
        {/* What lasts all day as a detailed list on top, then the day's hours with the timed things at their time. */}
        <div className={fill ? "max-h-[35%] shrink-0 overflow-y-auto" : undefined}>
          <DayList day={first} items={on(first).filter((i) => !isTimed(i))} onOpen={openItem} hideEmpty={on(first).some(isTimed)} />
        </div>
        <div className={`border-t border-border ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}>
          <TimeGrid days={[first]} timedOn={(d) => on(d).filter(isTimed)} today={today} onOpen={openItem} detailed fill={fill} />
        </div>
        {legendRow}
        {open && <ItemModal item={open} eventTeams={eventTeams} onClose={close} />}
      </div>
    );
  }

  const box = fill ? "hidden md:flex md:min-h-0 md:flex-1 md:flex-col" : "hidden md:block";
  return (
    <div className={fill ? "flex min-h-0 flex-1 flex-col" : undefined}>
      {/* Week: the five days with their hours (tablets and up) */}
      {week && (
        <div className={box}>
          <TimeGrid
            days={days}
            allDay={(d) => on(d).filter((i) => !isTimed(i))}
            timedOn={(d) => on(d).filter(isTimed)}
            today={today}
            onOpen={openItem}
            fill={fill}
          />
        </div>
      )}

      {/* Month grid (tablets and up) */}
      {!week && (
        <div className={box}>
          <div className="grid shrink-0 grid-cols-5 border-b border-border text-xs font-medium text-muted">
            {(week ? days : WEEKDAYS).map((w, n) => (
              <div key={w} className={`px-2 py-1.5 ${week && w === today ? "text-foreground" : ""}`}>
                {week ? `${WEEKDAYS[n]} ${w.slice(8)}/${w.slice(5, 7)}` : w}
              </div>
            ))}
          </div>
          {/* Filling: the weeks share the height, and a full day scrolls inside itself. */}
          <div ref={gridRef} className={fill ? "grid min-h-0 flex-1 auto-rows-fr grid-cols-5" : "grid grid-cols-5"}>
            {days.map((d) => {
              const list = on(d);
              const isToday = d === today;
              // When not all fit, the last place goes to "+N more".
              const shown = list.length > limit ? Math.max(0, limit - 1) : list.length;
              return (
                <div
                  key={d}
                  className={`group ${fill ? "flex min-h-0 flex-col overflow-hidden" : perCell > 2 ? "min-h-[8.5rem]" : "min-h-[4.75rem]"} border-b border-r border-border p-1 [&:nth-child(5n)]:border-r-0 ${inMonth(d) ? "" : "opacity-45"}`}
                >
                  <div className="mb-0.5 flex items-center justify-between">
                    <span
                      className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs tabular-nums ${
                        isToday ? "bg-primary font-semibold text-(--primary-fg)" : "text-muted"
                      }`}
                    >
                      {Number(d.slice(8))}
                    </span>
                    {canAdd && (
                      <button
                        type="button"
                        onClick={() => setAdding(d)}
                        className="-my-0.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-muted opacity-0 shadow-sm hover:border-primary hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                        aria-label={`Add an event on ${fmtShortDay(d)}`}
                      >
                        <i className="pi pi-plus text-sm" aria-hidden />
                      </button>
                    )}
                  </div>
                  <div className={`space-y-0.5 ${fill ? "min-h-0 flex-1 overflow-hidden" : ""}`}>
                    {list.slice(0, shown).map((i) => (
                      <Chip key={i.key} item={i} onOpen={openItem} />
                    ))}
                  </div>
                  {/* At the bottom of the day: a quiet button that opens everything on it. */}
                  {shown < list.length && (
                    <button
                      type="button"
                      onClick={() => setMore({ day: d, items: list })}
                      className="mt-0.5 flex w-full shrink-0 cursor-pointer items-center justify-center gap-1 rounded bg-foreground/[0.04] px-1.5 py-0.5 text-[11px] leading-4 font-medium text-muted transition-colors hover:bg-foreground/[0.08] hover:text-foreground"
                    >
                      +{list.length - shown} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Agenda (phones) */}
      <ol className="divide-y divide-border md:hidden">
        {days
          .filter((d) => inMonth(d) && on(d).length)
          .map((d) => (
            <li key={d} className="flex gap-3 px-4 py-3">
              <span className={`w-16 shrink-0 text-xs ${d === today ? "font-semibold text-foreground" : "text-muted"}`}>{fmtShortDay(d)}</span>
              <span className="min-w-0 flex-1 space-y-1">
                {on(d).map((i) => (
                  <Chip key={i.key} item={i} onOpen={openItem} />
                ))}
              </span>
            </li>
          ))}
        {!days.some((d) => inMonth(d) && on(d).length) && <li className="px-4 py-6 text-sm text-muted">Nothing this month.</li>}
      </ol>

      {legendRow}

      {more && (
        <Modal title={fmtShortDay(more.day)} onClose={close}>
          <div className="space-y-1">
            {more.items.map((i) => (
              <Chip key={i.key} item={i} onOpen={openItem} />
            ))}
          </div>
        </Modal>
      )}
      {open && <ItemModal item={open} eventTeams={eventTeams} onClose={close} />}
      {adding && (
        <Modal title="New event" onClose={close}>
          <EventForm date={adding} teams={eventTeams} onDone={close} />
        </Modal>
      )}
    </div>
  );
}

/** "09:00–10:00" from an item's "Time: …" line; null when it lasts all day. */
const timeOf = (i: CalendarItem) => i.details?.find((l) => l.startsWith("Time: "))?.slice(6) ?? null;
/** Has a time of day and fits in one day, so it goes on the hour grid (everything else is "all day"). */
const isTimed = (i: CalendarItem) => i.start === i.end && !!timeOf(i);
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Start and end in minutes from midnight; an event without an end lasts an hour, and at least half an hour shows. */
function minutesOf(i: CalendarItem): [number, number] {
  const [a, b] = timeOf(i)!.split("–");
  const s = toMin(a);
  const e = b ? toMin(b) : s + 60;
  return [s, Math.max(e, s + 30)];
}

/** Side by side when they overlap: each timed item gets a lane, and the lanes of its overlapping group. */
function lanesFor(list: CalendarItem[]) {
  const sorted = [...list].map((i) => ({ i, m: minutesOf(i) })).sort((a, b) => a.m[0] - b.m[0] || b.m[1] - a.m[1]);
  const out: {
    i: CalendarItem;
    m: [number, number];
    lane: number;
    lanes: number;
  }[] = [];
  let group: typeof out = [];
  let groupEnd = -1;
  const close = () => {
    const n = Math.max(1, ...group.map((g) => g.lane + 1));
    for (const g of group) g.lanes = n;
    out.push(...group);
    group = [];
  };
  for (const x of sorted) {
    if (x.m[0] >= groupEnd && group.length) close();
    const taken = new Set(group.filter((g) => g.m[1] > x.m[0]).map((g) => g.lane));
    let lane = 0;
    while (taken.has(lane)) lane++;
    group.push({ ...x, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, x.m[1]);
  }
  if (group.length) close();
  return out;
}

const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

/**
 * Days as columns with the hours down the side: timed things sit at their time, as tall as they last. With `allDay`,
 * a strip on top holds what lasts all day (holidays, who is off, all-day events). `detailed` (one day) also shows each
 * item's details inside it.
 */
function TimeGrid({
  days,
  timedOn,
  allDay,
  today,
  onOpen,
  detailed = false,
  fill = false,
}: {
  days: string[];
  timedOn: (day: string) => CalendarItem[];
  allDay?: (day: string) => CalendarItem[];
  today: string;
  onOpen: (i: CalendarItem) => void;
  detailed?: boolean;
  /** Fill the height it is given; otherwise each hour gets a fixed height. */
  fill?: boolean;
}) {
  const perDay = days.map((d) => lanesFor(timedOn(d)));
  const all = perDay.flat();
  // Working hours, stretched to fit anything earlier or later.
  const startH = Math.min(8, ...all.map((x) => Math.floor(x.m[0] / 60)));
  const endH = Math.min(24, Math.max(18, ...all.map((x) => Math.ceil(x.m[1] / 60))));
  // Positions are shares of the whole span, so the grid can be any height: filling the screen, or a fixed one.
  const span = (endH - startH) * 60;
  const pct = (min: number) => `${(min / span) * 100}%`;
  const height = fill ? undefined : (endH - startH) * (detailed ? 64 : 52);
  const hours = Array.from({ length: endH - startH }, (_, n) => startH + n);
  const cols = {
    gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))`,
  };

  return (
    <div className={fill ? "flex min-h-0 flex-1 flex-col" : undefined}>
      {allDay && (
        <>
          <div className="grid shrink-0 border-b border-border text-xs font-medium text-muted" style={cols}>
            <span />
            {days.map((d, n) => (
              <div key={d} className={`border-l border-border px-2 py-1.5 ${d === today ? "text-foreground" : ""}`}>
                {WEEKDAYS[n]} {d.slice(8)}/{d.slice(5, 7)}
                {d === today && <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[10px] text-(--primary-fg)">Today</span>}
              </div>
            ))}
          </div>
          <div className="grid max-h-[30%] shrink-0 overflow-y-auto border-b border-border" style={cols}>
            <span className="px-1 py-1.5 text-right text-[10px] text-muted">All day</span>
            {days.map((d) => (
              <div key={d} className="min-h-8 space-y-0.5 border-l border-border p-1">
                {allDay(d).map((i) => (
                  <Chip key={i.key} item={i} onOpen={onOpen} />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      <div className={fill ? "grid min-h-[18rem] flex-1" : "grid"} style={{ ...cols, height }}>
        <div className="relative h-full">
          {hours.map((h) => (
            <span
              key={h}
              className={`absolute right-2 text-[10px] tabular-nums text-muted ${h === startH ? "mt-1" : "-translate-y-1/2"}`}
              style={{ top: pct((h - startH) * 60) }}
            >
              {hourLabel(h)}
            </span>
          ))}
        </div>
        {days.map((d, n) => (
          <div key={d} className={`relative h-full border-l border-border ${d === today ? "bg-primary/[0.03]" : ""}`}>
            {hours.map((h) => (
              <div key={h} className="absolute inset-x-0 border-t border-border/70" style={{ top: pct((h - startH) * 60) }} />
            ))}
            {perDay[n].map(({ i, m, lane, lanes }) => {
              const title = i.title.replace(/^\d{2}:\d{2} /, "");
              const more = (i.details ?? []).filter((l) => !l.startsWith("Time: ") && l !== "All day" && !l.startsWith("From the company"));
              return (
                <button
                  key={i.key}
                  type="button"
                  onClick={() => onOpen(i)}
                  title={`${timeOf(i)} ${title}`}
                  className={`absolute flex cursor-pointer flex-col justify-start overflow-hidden rounded-md border border-surface px-1.5 py-0.5 text-left text-[11px] leading-4 hover:brightness-95 ${
                    i.tone ?? TYPE_TONE[i.type]
                  } ${i.tentative ? "opacity-60" : ""}`}
                  style={{
                    top: pct(m[0] - startH * 60),
                    height: pct(m[1] - m[0]),
                    minHeight: 18,
                    left: `calc(${(lane / lanes) * 100}% + 2px)`,
                    width: `calc(${100 / lanes}% - 4px)`,
                  }}
                >
                  {/* Half an hour or less: the time and title on one line, so the title still shows. */}
                  {m[1] - m[0] <= 40 ? (
                    <span className="block truncate">
                      <span className="tabular-nums opacity-80">{timeOf(i)!.split("–")[0]}</span> <span className="font-medium">{title}</span>
                    </span>
                  ) : (
                    <>
                      <span className="block tabular-nums opacity-80">{timeOf(i)}</span>
                      <span className="block font-medium">{title}</span>
                      {i.audience && (
                        <span className="mt-0.5 flex">
                          <Audience audience={i.audience} />
                        </span>
                      )}
                    </>
                  )}
                  {detailed && m[1] - m[0] > 40 && more.length > 0 && <span className="mt-0.5 block whitespace-pre-line opacity-80">{more.join("\n")}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * One day in detail: everything on it as a row, all-day things first and then the rest by the time they start, each
 * with its details. A row opens the same window as a chip on the month.
 */
function DayList({ day, items, onOpen, hideEmpty = false }: { day: string; items: CalendarItem[]; onOpen: (i: CalendarItem) => void; hideEmpty?: boolean }) {
  const rows = [...items].sort((a, b) => {
    const [ta, tb] = [timeOf(a), timeOf(b)];
    if (!ta !== !tb) return ta ? 1 : -1;
    return (ta ?? "").localeCompare(tb ?? "") || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.title.localeCompare(b.title);
  });
  if (!rows.length) return hideEmpty ? null : <p className="px-4 py-6 text-center text-sm text-muted">Nothing all day on {fmtShortDay(day)}.</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((i) => {
        const time = timeOf(i);
        // The time is in its own column, so it comes off the title; the "Time:" line too.
        const title = time ? i.title.replace(/^\d{2}:\d{2} /, "") : i.title;
        const more = (i.details ?? []).filter((l) => !l.startsWith("Time: ") && l !== "All day");
        return (
          <li key={i.key}>
            <button type="button" onClick={() => onOpen(i)} className="flex w-full cursor-pointer gap-4 px-4 py-3 text-left hover:bg-foreground/[0.03]">
              <span className="w-28 shrink-0 pt-0.5 text-xs tabular-nums text-muted">{time ?? (i.start === i.end ? "All day" : fmtRange(i.start, i.end))}</span>
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${i.tone ?? TYPE_TONE[i.type]} ${i.tentative ? "opacity-60" : ""}`}
              >
                <i className={`pi ${i.icon ?? TYPE_ICON[i.type]} text-[11px]`} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-sm font-medium">
                  {title}
                  {i.tentative && <span className="ml-2 text-xs font-normal text-muted">waiting for approval</span>}
                </span>
                {more.length > 0 && <span className="block whitespace-pre-line text-xs text-muted">{more.join("\n")}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What opens when a thing on the calendar is clicked: its details, or the edit form when the person may change it. */
/** What each type is called in its popup (time off says its own kind). */
const TYPE_LABEL: Record<CalendarItem["type"], string> = {
  holiday: "Public holiday",
  religious: "Religious holiday",
  "us-holiday": "US holiday",
  blocked: "Blocked for time off",
  birthday: "Birthday",
  anniversary: "Work anniversary",
  event: "Event",
  google: "Google Calendar",
  "time-off": "Time off",
};

function ItemModal({ item, eventTeams, onClose }: { item: CalendarItem; eventTeams: EventTeamOption[]; onClose: () => void }) {
  return (
    <>
      {!item.event && !item.holiday && (
        <Modal title={item.title} onClose={onClose}>
          <ItemSummary item={item} />
          {item.type === "religious" && (
            <p className="text-xs text-muted">
              Not a day off for everyone. Celebrating it? Book it as a religious holiday under{" "}
              <Link href="/profile/time-off" className="underline">
                Time off on your profile
              </Link>
              .
            </p>
          )}
          {item.type === "us-holiday" && (
            <p className="text-xs text-muted">A holiday in the United States. Not a day off here; it is on the calendar so you know.</p>
          )}
          {item.blockId !== undefined && (
            <div className="flex justify-end border-t border-border pt-3">
              <UnblockButton id={item.blockId} what={fmtRange(item.start, item.end)} onDone={onClose} />
            </div>
          )}
        </Modal>
      )}
      {item.holiday && (
        <Modal title="Edit holiday" onClose={onClose}>
          <HolidayForm holiday={item.holiday} onDone={onClose} />
        </Modal>
      )}
      {item.event && (
        <Modal title="Edit event" onClose={onClose}>
          <EventForm event={item.event} teams={eventTeams} onDone={onClose} />
        </Modal>
      )}
    </>
  );
}

/**
 * The top of an item's popup, in the item's own colour and icon (as on the calendar): what it is and when, then
 * the rest of its details.
 */
function ItemSummary({ item }: { item: CalendarItem }) {
  // Time off starts its details with its kind ("Vacation", "Away"...): that becomes the label.
  const timeOff = item.type === "time-off";
  const label = timeOff ? (item.details?.[0] ?? TYPE_LABEL[item.type]) : TYPE_LABEL[item.type];
  const rest = (timeOff ? item.details?.slice(1) : item.details) ?? [];
  return (
    <>
      <div
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${item.tone ?? TYPE_TONE[item.type]} ${
          item.tentative ? "border border-dashed border-current/50" : ""
        }`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-current/10">
          <i className={`pi ${item.icon ?? TYPE_ICON[item.type]} text-base`} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">{label}</span>
          <span className="block text-xs tabular-nums opacity-80">{fmtRange(item.start, item.end)}</span>
        </span>
      </div>
      {rest.length > 0 && (
        <ul className="space-y-1 text-sm">
          {rest.map((line, n) => (
            <li key={n}>{line}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** "New event" button for the page header. */
export function NewEventButton({ teams }: { teams: EventTeamOption[] }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="p-button p-component gap-2" onClick={() => setOpen(true)}>
        <i className="pi pi-plus text-sm" aria-hidden /> New event
      </button>
      {open && (
        <Modal title="New event" onClose={close}>
          <EventForm teams={teams} onDone={close} />
        </Modal>
      )}
    </>
  );
}
