import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { Avatar } from "@/components/avatar";
import { BackButton } from "@/components/back-button";
import { LeaveTiles } from "@/components/balance-tiles";
import { ChartTip } from "@/components/charts/chart-tip";
import { ChartViews } from "@/components/charts/chart-views";
import { StackedColumns, type StackColumn, type StackSeries } from "@/components/charts/stacked-columns";
import { Crumb } from "@/components/crumb";
import { EditPersonButton } from "@/components/edit-person-button";
import { LeaveRequests, type LeaveRequest } from "@/components/leave-requests";
import { PersonUpcomingCalendar, type UpcomingOff } from "@/components/person-upcoming-calendar";
import { DetailSkeleton } from "@/components/page-skeleton";
import { KindBadge } from "@/components/time-off";
import { filterCounts, matchesFilter, STATUS_FILTERS, StatusFilter, type StatusFilterKey } from "@/components/time-off-status-filter";
import { pageGuard } from "@/lib/auth";
import { config } from "@/lib/config";
import { dmy, fmtDays, fmtRange, ymd } from "@/lib/days";
import { localDay } from "@/lib/format";
import { daysOffBetween } from "@/lib/holidays";
import { balanceFor, canDecide, canManagePerson, countDays, KIND_LABEL, TIME_OFF_KINDS, workingDays, type TimeOffKind } from "@/lib/time-off";
import { documentsFor } from "@/lib/time-off-documents";

/** The kinds of time off in the charts: always this order and these colours (checked for colour blindness and contrast in light and dark). */
const SERIES: StackSeries[] = [
  { key: "vacation", label: KIND_LABEL.vacation, color: "#0084d1" },
  { key: "sick", label: KIND_LABEL.sick, color: "#ff2056" },
  { key: "personal", label: KIND_LABEL.personal, color: "#8e51ff" },
  { key: "religious", label: KIND_LABEL.religious, color: "#e17100" },
  { key: "unpaid", label: KIND_LABEL.unpaid, color: "#71717b" },
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The filters on a person's requests: the ones on HR → Requests, plus Waiting (they can be decided here). All unless asked. */
const FILTER_KEYS = ["waiting", "active", "rejected", "all"] as const satisfies readonly StatusFilterKey[];

/** A person page link that keeps the year and the status filter (each left out when it is the default). */
function personHref(id: number, year: number | null, show: StatusFilterKey) {
  const q = new URLSearchParams();
  if (year !== null) q.set("year", String(year));
  if (show !== "all") q.set("show", show);
  const s = q.toString();
  return `/hr/people/${id}${s ? `?${s}` : ""}`;
}

const zero = () => Object.fromEntries(TIME_OFF_KINDS.map((k) => [k, 0])) as Record<TimeOffKind, number>;

/** "2 years 3 months" since a start day. */
function tenure(from: string, today: string) {
  const months = (Number(today.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(from.slice(5, 7)) - (today.slice(8) < from.slice(8) ? 1 : 0);
  if (months < 1) return "less than a month";
  const [y, m] = [Math.floor(months / 12), months % 12];
  return [y && `${y} ${y === 1 ? "year" : "years"}`, m && `${m} ${m === 1 ? "month" : "months"}`].filter(Boolean).join(" ");
}

/**
 * The year filter for everything below it: a bar with what is shown on the left and the years as a segmented control
 * (the same look as the status filter on Requests). Many years: arrows around the selected one instead.
 */
function YearFilter({ id, year, min, max, show }: { id: number; year: number; min: number; max: number; show: StatusFilterKey }) {
  const href = (y: number) => personHref(id, y, show);
  const tab = (on: boolean) =>
    `flex h-7 items-center rounded-md px-3 text-xs font-medium tabular-nums ${on ? "bg-foreground text-background" : "text-muted hover:bg-foreground/5 hover:text-foreground"}`;
  const years = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const arrow = (to: number, icon: string, label: string) =>
    to >= min && to <= max ? (
      <Link href={href(to)} className={tab(false)} aria-label={label} scroll={false}>
        <i className={`pi ${icon} text-[10px]`} aria-hidden />
      </Link>
    ) : (
      <span className={`${tab(false)} opacity-30`} aria-hidden>
        <i className={`pi ${icon} text-[10px]`} />
      </span>
    );
  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
      <h2 className="flex items-center gap-2.5 text-sm font-semibold">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-foreground/5 text-muted" aria-hidden>
          <i className="pi pi-filter text-xs" />
        </span>
        Time off
        <span className="font-normal text-muted">in {year}</span>
      </h2>
      <div className="ml-auto flex items-center gap-2">
        <span className="text-xs text-muted">Year</span>
        <nav className="flex items-center gap-0.5 rounded-lg border border-border p-0.5" aria-label="Year">
          {years.length <= 6 ? (
            years.map((y) => (
              <Link key={y} href={href(y)} className={tab(y === year)} aria-current={y === year ? "page" : undefined} scroll={false}>
                {y}
              </Link>
            ))
          ) : (
            <>
              {arrow(year - 1, "pi-chevron-left", `Show ${year - 1}`)}
              <span className={tab(true)}>{year}</span>
              {arrow(year + 1, "pi-chevron-right", `Show ${year + 1}`)}
            </>
          )}
        </nav>
      </div>
    </div>
  );
}

/**
 * One person's time off, for their team lead or a super admin: the year's balance, how their days off spread over the
 * months, the last few years side by side, and every request of the year.
 */
async function PersonContent({ params, search }: { params: Promise<{ id: string }>; search: Promise<{ year?: string; show?: string }> }) {
  await connection();
  const auth = await pageGuard("super_admin", "leader");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const person = await db.query.users.findFirst({ where: eq(schema.users.id, id) });
  if (!person) notFound();
  if (!canManagePerson(auth, person)) redirect("/hr/people");

  const today = localDay(new Date(), config.timeZone);
  const current = Number(today.slice(0, 4));
  const history = await db.select().from(schema.timeOff).where(eq(schema.timeOff.userId, id)).orderBy(desc(schema.timeOff.startDate));
  // The years there is something to show for: from their start (or their first time off) up to next year.
  const firstYear = Math.min(
    current,
    person.startedOn ? Number(person.startedOn.slice(0, 4)) : current,
    ...history.map((t) => Number(t.startDate.slice(0, 4))),
  );
  const lastYear = Math.max(current + 1, ...history.map((t) => Number(t.endDate.slice(0, 4))));
  const query = await search;
  const asked = Number(query.year);
  const show: StatusFilterKey = STATUS_FILTERS.find((f) => f.key === query.show)?.key ?? "all";
  const year = Number.isInteger(asked) && asked >= firstYear && asked <= lastYear ? asked : current;
  const [yearStart, yearEnd] = [ymd(year, 1, 1), ymd(year, 12, 31)];
  // Year by year: the last five years up to the one shown.
  const fromYear = Math.max(firstYear, year - 4);

  const [balance, daysOff, allTeams, documents] = await Promise.all([
    balanceFor(id, year, today),
    daysOffBetween(ymd(Math.min(fromYear, firstYear), 1, 1), ymd(lastYear, 12, 31)),
    db.select().from(schema.teams).orderBy(asc(schema.teams.name)),
    documentsFor(history.filter((t) => t.kind === "sick").map((t) => t.id)),
  ]);
  const team = allTeams.find((t) => t.id === person.teamId) ?? null;
  const decidedBy = (t: (typeof history)[number]) => (t.status === "cancelled" ? t.cancelledById : t.decidedById);
  // A team lead's own team lead: the leader of the team their team reports to.
  const above = team?.leaderId === id ? (allTeams.find((t) => t.id === team.parentTeamId)?.leaderId ?? null) : (team?.leaderId ?? null);
  const nameIds = [...new Set([above, ...history.map(decidedBy)].filter((v): v is number => v !== null))];
  const names = new Map(
    nameIds.length
      ? (await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, nameIds))).map((u) => [u.id, u.name])
      : [],
  );
  const lead = above !== null && above !== id ? (names.get(above) ?? null) : null;

  // Only time off that counts: approved (sick leave is stored as approved the moment it is recorded).
  const approved = history.filter((t) => t.status === "approved");
  const inYear = approved.filter((t) => t.startDate <= yearEnd && t.endDate >= yearStart);

  // Days taken this year by kind and by month, and which time off falls in each month.
  const taken = zero();
  const byMonth = MONTHS.map(() => zero());
  const monthItems = MONTHS.map(() => new Set<(typeof inYear)[number]>());
  for (const t of inYear) {
    const weight = t.halfDay ? 0.5 : 1;
    for (const d of workingDays(t, daysOff, yearStart, yearEnd)) {
      const m = Number(d.slice(5, 7)) - 1;
      taken[t.kind] += weight;
      byMonth[m][t.kind] += weight;
      monthItems[m].add(t);
    }
  }
  // The time off in a column, for its tooltip: "Sick leave 18/11/2026 – 20/11/2026", at most four lines.
  const listed = (items: Set<(typeof inYear)[number]>) => {
    const lines = [...items].map((t) => `${KIND_LABEL[t.kind]} ${fmtRange(t.startDate, t.endDate)}`);
    return lines.length > 4 ? [...lines.slice(0, 3), `and ${lines.length - 3} more`] : lines;
  };
  const byYear = Array.from({ length: year - fromYear + 1 }, (_, i) => fromYear + i).map((y) => {
    const v = zero();
    for (const t of approved) v[t.kind] += countDays(t, daysOff, ymd(y, 1, 1), ymd(y, 12, 31));
    return { year: y, v };
  });

  const sickSpells = inYear.filter((t) => t.kind === "sick");
  // Sick leave that is over (or under way) and still has no sick note.
  const noNote = sickSpells.filter((t) => t.startDate <= today && !(documents.get(t.id) ?? []).length);
  const waiting = history.filter((t) => t.status === "pending" && t.endDate >= today);
  // Off today, or else the next time off already approved.
  const now = approved.find((t) => t.startDate <= today && t.endDate >= today);
  const next = now ?? [...approved].reverse().find((t) => t.startDate > today);
  // For the calendar next to the chart: time off from today on, approved or waiting, soonest first.
  const upcoming: UpcomingOff[] = history
    .filter((t) => t.endDate >= today && (t.status === "approved" || t.status === "pending"))
    .reverse()
    .map((t) => ({ id: t.id, kind: t.kind, startDate: t.startDate, endDate: t.endDate, halfDay: t.halfDay, pending: t.status === "pending" }));
  const holidaysAhead = [...daysOff].filter((d) => d >= today.slice(0, 7));

  const monthColumns: StackColumn[] = byMonth.map((v, i) => ({
    key: String(i),
    label: MONTHS[i],
    values: v,
    context: [`${MONTHS_LONG[i]} ${year}`, ...listed(monthItems[i])].join("\n"),
  }));
  const yearColumns: StackColumn[] = byYear.map(({ year: y, v }) => ({ key: String(y), label: String(y), values: v, context: String(y) }));

  // The year's requests, plus every request still waiting for approval whatever year it falls in, so none is missed.
  const yearRequests = history.filter((t) => t.status === "pending" || (t.startDate <= yearEnd && t.endDate >= yearStart));
  const requestCounts = filterCounts(FILTER_KEYS, yearRequests);
  const showLabel = STATUS_FILTERS.find((f) => f.key === show)!.label.toLowerCase();
  const requests: LeaveRequest[] = yearRequests
    .filter((t) => matchesFilter(show, t.status))
    .map((t) => ({
      id: t.id,
      kind: t.kind,
      status: t.status,
      startDate: t.startDate,
      endDate: t.endDate,
      halfDay: t.halfDay,
      days: countDays(t, daysOff),
      decisionNote: t.decisionNote,
      decidedBy: decidedBy(t) !== null ? (names.get(decidedBy(t)!) ?? null) : null,
      documents: t.kind === "sick" ? (documents.get(t.id) ?? []) : undefined,
    }));

  // A team lead looks at their own page too, but can't decide their own requests.
  const decides = canDecide(auth, person);
  const leaderIds = new Set(allTeams.map((t) => t.leaderId).filter((v) => v !== null));
  const admin = auth.role === "super_admin";

  return (
    <div className="space-y-4">
      <div>
        <BackButton fallback="/hr/people" />
      </div>
      <Crumb name={person.name} />

      <header className="card flex flex-wrap items-center gap-4 p-5">
        <Avatar name={person.name} userId={person.id} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {person.name}
            {leaderIds.has(person.id) && <span className="badge">Team lead</span>}
            {person.role === "super_admin" && <span className="badge">Super admin</span>}
          </h1>
          <p className="text-sm text-muted">
            {[person.jobTitle, team ? `${team.name}${lead ? ` · team lead ${lead}` : ""}` : "No team"].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-1 text-xs text-muted">
            {person.startedOn ? `Started ${dmy(person.startedOn)} (${tenure(person.startedOn, today)})` : "Start date not set"} ·{" "}
            {fmtDays(person.annualLeaveDays)} of vacation a year
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <EditPersonButton
            person={{
              id: person.id,
              name: person.name,
              email: person.email,
              teamId: person.teamId,
              role: person.role,
              hubstaffUserId: person.hubstaffUserId,
              jobTitle: person.jobTitle,
              startedOn: person.startedOn,
              isLeader: leaderIds.has(person.id),
              annualLeaveDays: person.annualLeaveDays,
              phone: person.phone,
              birthDate: person.birthDate,
              address: person.address,
              canSetDays: admin || person.id !== auth.user.id,
            }}
            teams={allTeams.map((t) => ({ id: t.id, name: t.name }))}
            full={admin}
          />
        </div>
        {(next || waiting.length > 0) && (
          <div className="flex w-full flex-wrap gap-2 border-t border-border pt-3 text-xs">
            {next && (
              <span className="flex items-center gap-2">
                <span className="text-muted">{now ? "Off now" : "Next time off"}</span>
                <KindBadge kind={next.kind} />
                <span className="font-medium">{fmtRange(next.startDate, next.endDate)}</span>
              </span>
            )}
            {waiting.length > 0 && (
              <Link href={decides ? `${personHref(id, null, "waiting")}#requests` : "/hr/requests"} className="ml-auto flex items-center gap-1.5 font-medium text-amber-700 hover:underline dark:text-amber-400">
                <i className="pi pi-inbox text-xs" aria-hidden />
                {waiting.length} {waiting.length === 1 ? "request" : "requests"} waiting for approval
              </Link>
            )}
          </div>
        )}
      </header>

      <YearFilter id={id} year={year} min={firstYear} max={lastYear} show={show} />

      <LeaveTiles
        b={balance}
        taken={taken}
        today={today}
        sickNote={
          sickSpells.length ? (
            <>
              {sickSpells.length} {sickSpells.length === 1 ? "time" : "times"} ·{" "}
              {noNote.length ? (
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  {noNote.length} {noNote.length === 1 ? "note" : "notes"} missing
                </span>
              ) : (
                "notes all in"
              )}
            </>
          ) : (
            `Not off sick in ${year}`
          )
        }
      />

      {/* Days off by month or by year (one card, a switch), and next to it the upcoming time off as a calendar. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section className="card min-w-0 p-5">
        <ChartTip>
          <ChartViews
            title="Days off"
            views={[
              {
                key: "month",
                label: "By month",
                sub: `Working days off in ${year}`,
                chart: (
                  <StackedColumns
                    series={SERIES}
                    columns={monthColumns}
                    ariaLabel={`Days off per month in ${year}, by kind`}
                    empty={`No time off in ${year}.`}
                  />
                ),
              },
              {
                key: "year",
                label: "By year",
                sub: byYear.length > 1 ? `Working days off, ${fromYear}–${year}` : `Working days off in ${year}`,
                chart: (
                  <StackedColumns
                    series={SERIES}
                    columns={yearColumns}
                    ariaLabel={`Days off per year from ${fromYear} to ${year}, by kind`}
                    empty="No time off yet."
                  />
                ),
              },
            ]}
          />
        </ChartTip>
      </section>
      <PersonUpcomingCalendar items={upcoming} holidays={holidaysAhead} today={today} />
      </div>

      <section id="requests" className="card scroll-mt-4 overflow-hidden p-5 pb-0">
        {/* The title on the left, the status filters on the right, over one line across the card. */}
        <div className="-mx-5 flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 pb-4">
          <h2 className="font-semibold">{show === "waiting" ? "Waiting requests" : `Requests in ${year}`}</h2>
          <StatusFilter keys={FILTER_KEYS} active={show} counts={requestCounts} href={(k) => personHref(id, year, k)} />
        </div>
        <div className="-mx-5">
          <LeaveRequests
            items={requests}
            empty={show === "all" ? `${person.name} has no time off in ${year}.` : show === "waiting" ? "Nothing waiting for approval." : `Nothing ${showLabel} in ${year}.`}
            decideFor={decides ? person.name : undefined}
          />
        </div>
      </section>
    </div>
  );
}

export default function PersonPage({ params, searchParams }: PageProps<"/hr/people/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <PersonContent params={params} search={searchParams as Promise<{ year?: string; show?: string }>} />
    </Suspense>
  );
}
