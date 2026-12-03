import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { HrCalendar } from "@/components/hr-calendar";
import { MonthSwitch } from "@/components/hr-switches";
import { DayPicker } from "@/components/day-picker";
import { PendingFrame } from "@/components/pending-frame";
import { RememberCalendar } from "@/components/remember-calendar";
import { CalendarSkeleton } from "@/components/page-skeleton";
import { pageGuard } from "@/lib/auth";
import { CALENDAR_COOKIE } from "@/lib/calendar-filters";
import { config } from "@/lib/config";
import { addDays, fmtShortDay, isDay, isWeekend, monthBounds, weekday, ymd } from "@/lib/days";
import { localDay } from "@/lib/format";
import { companyCalendar, myTeamIds } from "@/lib/hr-calendar";

type View = "month" | "week" | "day";

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-sm ${tone}`} aria-hidden />
      {label}
    </span>
  );
}

const mondayOf = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
/** The next (or previous) working day. */
const stepDay = (d: string, n: 1 | -1) => {
  let x = addDays(d, n);
  while (isWeekend(x)) x = addDays(x, n);
  return x;
};
const short = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

const hrefFor = (view: View, day: string, team: boolean) =>
  (view === "month" ? `/calendar?m=${day.slice(0, 7)}` : `/calendar?v=${view}&d=${day}`) + (team ? "&who=team" : "");

/** Month, Week and Day, as one segmented control. */
function ViewSwitch({ view, anchor, team }: { view: View; anchor: string; team: boolean }) {
  const tab = (on: boolean) => `rounded-md px-2.5 py-1 text-xs font-medium ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  return (
    <nav className="flex items-center gap-0.5 rounded-lg border border-border p-0.5" aria-label="Calendar view">
      {(["month", "week", "day"] as const).map((v) => (
        <Link key={v} href={hrefFor(v, anchor, team)} className={tab(v === view)} aria-current={v === view ? "page" : undefined}>
          {v === "month" ? "Month" : v === "week" ? "Week" : "Day"}
        </Link>
      ))}
    </nav>
  );
}

/** Everyone / My team, keeping the view and the day shown. Hidden for people without a team. */
function WhoSwitch({ view, anchor, team }: { view: View; anchor: string; team: boolean }) {
  const tab = (on: boolean) => `rounded-md px-2.5 py-1 text-xs font-medium ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  return (
    <nav className="flex items-center gap-0.5 rounded-lg border border-border p-0.5" aria-label="Whose calendar">
      <Link href={hrefFor(view, anchor, false)} className={tab(!team)} aria-current={!team ? "page" : undefined}>
        Everyone
      </Link>
      <Link href={hrefFor(view, anchor, true)} className={tab(team)} aria-current={team ? "page" : undefined}>
        My team
      </Link>
    </nav>
  );
}

/** Today, then ‹ the week or day shown ›. */
function StepSwitch({ view, day, today, team }: { view: "week" | "day"; day: string; today: string; team: boolean }) {
  const link = "flex h-8 w-8 items-center justify-center rounded-md hover:bg-foreground/5";
  const [prev, next] = view === "week" ? [addDays(day, -7), addDays(day, 7)] : [stepDay(day, -1), stepDay(day, 1)];
  const showsToday = view === "week" ? mondayOf(today) === day : today === day;
  const label = view === "week" ? `${short(day)} – ${short(addDays(day, 4))}/${addDays(day, 4).slice(0, 4)}` : fmtShortDay(day);
  return (
    <span className="flex items-center gap-1 text-sm">
      {!showsToday && (
        <Link href={hrefFor(view, view === "week" ? mondayOf(today) : today, team)} className="mr-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-foreground/5">
          Today
        </Link>
      )}
      <Link href={hrefFor(view, prev, team)} className={link} aria-label={view === "week" ? "Previous week" : "Previous day"}>
        <i className="pi pi-chevron-left text-xs" aria-hidden />
      </Link>
      <DayPicker label={label} day={day} view={view} team={team} />
      <Link href={hrefFor(view, next, team)} className={link} aria-label={view === "week" ? "Next week" : "Next day"}>
        <i className="pi pi-chevron-right text-xs" aria-hidden />
      </Link>
    </span>
  );
}

/** The company calendar for everyone: who is off, the company Google Calendar, events, holidays, birthdays and anniversaries. */
async function CalendarContent({ params }: { params: Promise<{ m?: string; v?: string; d?: string; who?: string }> }) {
  await connection();
  const auth = await pageGuard();
  const today = localDay(new Date(), config.timeZone);
  const { m, d, ...rest } = await params;
  let { v, who } = rest;
  // Opened plainly (the menu, or coming back from another page): the view and Everyone / My team from last time.
  if (!m && !v && !d && !who) {
    const saved = new URLSearchParams(decodeURIComponent((await cookies()).get(CALENDAR_COOKIE)?.value ?? ""));
    [v, who] = [saved.get("v") ?? undefined, saved.get("who") ?? undefined];
  }
  const hasTeam = myTeamIds(auth).length > 0;
  const view: View = v === "week" || v === "day" ? v : "month";
  const wanted = d && isDay(d) ? d : today;

  let month: string, first: string, last: string, from: string, to: string, anchor: string;
  if (view === "month") {
    month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
    ({ first, last } = monthBounds(month));
    const year = Number(month.slice(0, 4));
    // The grid shows a few days of the months around this one too.
    [from, to] = [ymd(year, Number(month.slice(5)) - 1, 23), ymd(year, Number(month.slice(5)) + 1, 7)];
    anchor = today.slice(0, 7) === month ? today : first;
  } else if (view === "week") {
    first = mondayOf(wanted);
    last = addDays(first, 4);
    [from, to, month, anchor] = [first, last, first.slice(0, 7), wanted];
  } else {
    // A weekend day moves on to the Monday.
    first = last = isWeekend(wanted) ? stepDay(wanted, 1) : wanted;
    [from, to, month, anchor] = [first, first, first.slice(0, 7), first];
  }

  // My team: only the people (and team events) of the person's own teams.
  const { items, narrowed: team } = await companyCalendar(auth, from, to, who === "team" && hasTeam, { away: true });
  // Read-only here: changing events and holidays is done on the HR calendar.
  const shown = items.map((i) => ({ ...i, event: undefined, holiday: undefined, blockId: undefined }));

  return (
    // On tablets and up the calendar fills the screen under the top bar (the page has 1.5rem of padding above and below).
    // While another month, week or day loads, a bar runs along the top and the calendar fades.
    <PendingFrame className="card overflow-hidden md:flex md:h-[calc(100dvh-6.5rem)] md:min-h-[28rem] md:flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="sr-only">Calendar</h1>
          <ViewSwitch view={view} anchor={anchor} team={team} />
          {hasTeam && <WhoSwitch view={view} anchor={anchor} team={team} />}
        </div>
        {view === "month" ? (
          <MonthSwitch base="/calendar" month={month} current={today.slice(0, 7)} team={team} />
        ) : (
          <StepSwitch view={view} day={first} today={today} team={team} />
        )}
      </div>
      <RememberCalendar view={view} team={team} />
      <HrCalendar
        view={view}
        fill
        month={month}
        first={first}
        last={last}
        today={today}
        items={shown}
        eventTeams={[]}
        perCell={5}
        legend={
          <>
            <Legend tone="bg-teal-500/40" label="Google Calendar" />
            <Legend tone="bg-sky-500/40" label="Vacation" />
            <Legend tone="bg-pink-500/40" label="Sick leave" />
            <Legend tone="bg-violet-500/40" label="Personal day" />
            <Legend tone="bg-zinc-500/40" label="Unpaid leave / away" />
            <Legend tone="bg-primary" label="Event" />
            <Legend tone="bg-emerald-500/40" label="Public holiday" />
            <Legend tone="bg-amber-500/40" label="Religious holiday" />
            <Legend tone="bg-blue-500/40" label="US holiday" />
            <Legend tone="bg-fuchsia-500/40" label="Birthday" />
            <Legend tone="bg-indigo-500/40" label="Work anniversary" />
            <Legend tone="bg-red-500/40" label="Blocked for time off" />
          </>
        }
      />
    </PendingFrame>
  );
}

export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const params = searchParams.then((p) => ({
    m: typeof p.m === "string" ? p.m : undefined,
    v: typeof p.v === "string" ? p.v : undefined,
    d: typeof p.d === "string" ? p.d : undefined,
    who: typeof p.who === "string" ? p.who : undefined,
  }));
  return (
    <Suspense fallback={<CalendarSkeleton />}>
      <CalendarContent params={params} />
    </Suspense>
  );
}
