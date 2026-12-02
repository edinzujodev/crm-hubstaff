import { Suspense } from "react";
import { connection } from "next/server";
import { HrCalendar } from "@/components/hr-calendar";
import { MonthSwitch } from "@/components/hr-switches";
import { TableSkeleton } from "@/components/page-skeleton";
import { pageGuard } from "@/lib/auth";
import { config } from "@/lib/config";
import { monthBounds, ymd } from "@/lib/days";
import { localDay } from "@/lib/format";
import { companyCalendar } from "@/lib/hr-calendar";

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-sm ${tone}`} aria-hidden />
      {label}
    </span>
  );
}

/** The company calendar for everyone: who is off, the company Google Calendar, events, holidays, birthdays and anniversaries. */
async function CalendarContent({ params }: { params: Promise<{ m?: string }> }) {
  await connection();
  const auth = await pageGuard();
  const today = localDay(new Date(), config.timeZone);
  const { m } = await params;
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
  const { first, last } = monthBounds(month);
  const year = Number(month.slice(0, 4));
  // The grid shows a few days of the months around this one too.
  const [from, to] = [ymd(year, Number(month.slice(5)) - 1, 23), ymd(year, Number(month.slice(5)) + 1, 7)];
  const { items } = await companyCalendar(auth, from, to, false, { away: true });
  // Read-only here: changing events and holidays is done on the HR calendar.
  const shown = items.map((i) => ({ ...i, event: undefined, holiday: undefined, blockId: undefined }));

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h1 className="text-lg font-semibold">Calendar</h1>
        <MonthSwitch base="/calendar" month={month} current={today.slice(0, 7)} team={false} />
      </div>
      <HrCalendar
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
            <Legend tone="bg-rose-500/40" label="Sick leave" />
            <Legend tone="bg-violet-500/40" label="Personal day" />
            <Legend tone="bg-zinc-500/40" label="Unpaid leave / away" />
            <Legend tone="bg-primary" label="Event" />
            <Legend tone="bg-emerald-500/40" label="Public holiday" />
            <Legend tone="bg-amber-500/40" label="Religious holiday" />
            <Legend tone="bg-blue-500/40" label="US holiday" />
            <Legend tone="bg-pink-500/40" label="Birthday" />
            <Legend tone="bg-indigo-500/40" label="Work anniversary" />
            <Legend tone="bg-red-500/40" label="Blocked for time off" />
          </>
        }
      />
    </section>
  );
}

export default function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const params = searchParams.then((p) => ({ m: typeof p.m === "string" ? p.m : undefined }));
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <CalendarContent params={params} />
    </Suspense>
  );
}
