import { and, asc, eq, gte, inArray, isNull, lte, ne, or } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CalendarItem } from "@/components/hr-calendar";
import type { Auth } from "@/lib/auth";
import { addDays, fmtRange, fmtShortDay, isWeekend, ymd } from "@/lib/days";
import { blockedBetween, holidaysBetween, sameMeaning } from "@/lib/holidays";
import { AWAY_ICON, canManagePerson, KIND_ICON, KIND_LABEL, KIND_TONE, statusLabel, type TimeOffKind, type TimeOffStatus } from "@/lib/time-off";
import { describeRepeat, occurrences } from "@/lib/recurrence";
import { calendarConnection, googleEventsBetween } from "@/lib/google-calendar";

/** The teams whose things "My team" shows: the person's own team, plus the teams they lead. */
export const myTeamIds = (auth: Auth) =>
  [...new Set([auth.user.teamId, ...auth.ledTeamIds].filter((t): t is number => t !== null))];

/** A birthday or start date in a given year; 29 February falls on the 28th in other years. */
function sameDayIn(year: number, day: string) {
  const [m, d] = [Number(day.slice(5, 7)), Number(day.slice(8))];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return ymd(year, m, m === 2 && d === 29 && !leap ? 28 : d);
}

/**
 * Everything on the company calendar from `from` to `to`: holidays, days blocked for time off, events (repeats
 * spread out), birthdays and work anniversaries; with `away`, who is off too. With `teamOnly`, events and people
 * are narrowed to the person's teams. Items carry edit data when the person may change them (the /hr page uses it;
 * widgets ignore it).
 */
export async function companyCalendar(auth: Auth, from: string, to: string, teamOnly = false, { away = false }: { away?: boolean } = {}) {
  const admin = auth.role === "super_admin";
  const myTeams = myTeamIds(auth);
  const narrowed = teamOnly && myTeams.length > 0;

  const [users, teams, holidays, blocked, events, google, off, calendar] = await Promise.all([
    db.select().from(schema.users).orderBy(asc(schema.users.name)),
    db.select({ id: schema.teams.id, name: schema.teams.name }).from(schema.teams).orderBy(asc(schema.teams.name)),
    holidaysBetween(from, to),
    blockedBetween(from, to),
    db
      .select()
      .from(schema.events)
      .where(
        and(
          lte(schema.events.startDate, to),
          // A repeating event can show up long after its first day; occurrences() picks the dates below.
          or(gte(schema.events.endDate, from), ne(schema.events.repeat, "none")),
          admin && !narrowed
            ? undefined
            : myTeams.length
              ? or(isNull(schema.events.teamId), inArray(schema.events.teamId, myTeams))
              : isNull(schema.events.teamId),
        ),
      ),
    googleEventsBetween(from, to),
    away ? awayBetween(auth, from, to, teamOnly) : Promise.resolve([]),
    calendarConnection(),
  ]);
  // Whose Google Calendar it is: the person in the app with that Google account (or who connected it).
  const calendarOwner = calendar
    ? (users.find((u) => u.email.toLowerCase() === calendar.email.toLowerCase()) ?? users.find((u) => u.id === calendar.connectedById))?.name ?? calendar.email
    : null;
  const inScope = (u: { teamId: number | null }) => !narrowed || (u.teamId !== null && myTeams.includes(u.teamId));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const items: CalendarItem[] = [];

  for (const h of holidays) {
    items.push({
      key: `h-${h.date}-${h.region}-${h.name}`,
      type: h.region === "us" ? "us-holiday" : h.dayOff ? "holiday" : "religious",
      start: h.date,
      end: h.date,
      title: h.region === "us" ? `US: ${h.name}` : h.name,
      details: [h.region === "us" ? "US holiday." : h.dayOff ? "Public holiday: a day off for everyone." : "Religious holiday."],
      holiday: admin ? { date: h.date, name: h.name, dayOff: h.dayOff, region: h.region, source: h.source, id: h.id } : undefined,
    });
  }

  for (const b of blocked) {
    items.push({
      key: `x-${b.id}`,
      type: "blocked",
      start: b.startDate,
      end: b.endDate,
      title: `Blocked: ${b.reason}`,
      details: [`Nobody can take time off ${fmtRange(b.startDate, b.endDate)}.`, "Sick leave can still be recorded."],
      blockId: admin ? b.id : undefined,
    });
  }

  const canEdit = (teamId: number | null) => admin || (teamId !== null && auth.role === "leader" && auth.ledTeamIds.includes(teamId));
  for (const e of events) {
    const time = e.startTime ? `${e.startTime}${e.endTime ? `–${e.endTime}` : ""}` : null;
    const repeats = describeRepeat(e);
    const editable = canEdit(e.teamId)
      ? {
          id: e.id,
          title: e.title,
          description: e.description,
          location: e.location,
          startDate: e.startDate,
          endDate: e.endDate,
          startTime: e.startTime,
          endTime: e.endTime,
          teamId: e.teamId,
          repeat: e.repeat,
          repeatDays: e.repeatDays,
          repeatUntil: e.repeatUntil,
        }
      : undefined;
    for (const o of occurrences(e, from, to)) {
      items.push({
        key: `e-${e.id}-${o.start}`,
        type: "event",
        start: o.start,
        end: o.end,
        title: time && o.start === o.end ? `${e.startTime} ${e.title}` : e.title,
        repeats: !!repeats,
        audience: e.teamId ? { team: true, label: teamName.get(e.teamId) ?? "A team" } : { team: false, label: "Everyone" },
        details: [
          time ? `Time: ${time}` : "All day",
          repeats ? `Repeats: ${repeats}` : "",
          `For: ${e.teamId ? (teamName.get(e.teamId) ?? "a team") : "the whole company"}`,
          e.description ?? "",
        ].filter(Boolean),
        event: editable,
      });
    }
  }

  // The company Google Calendar (HR → Google Calendar): for everyone, read-only. Its events only show as "Busy",
  // with the time: the name, place and description stay hidden. (The name is kept until the merge below, which
  // uses it to find holidays that are on both calendars, and is replaced right after.)
  const allDayGoogle = new Set<string>();
  for (const g of google.events) {
    if (!g.startTime) allDayGoogle.add(`g-${g.id}`);
    const time = g.startTime ? `${g.startTime}${g.endTime ? `–${g.endTime}` : ""}` : null;
    items.push({
      key: `g-${g.id}`,
      type: "google",
      start: g.start,
      end: g.end,
      title: g.title,
      details: [time ? `Time: ${time}` : "All day", "From the company Google Calendar."],
    });
  }

  // Who is off. The kind and the note only show to the person and whoever approves for them (sick leave stays
  // private); everyone else sees "Away". Requests still waiting show faded, to those who may see them.
  for (const t of off) {
    const kind = t.kind === "out" ? null : t.kind;
    items.push({
      key: `t-${t.id}`,
      type: "time-off",
      start: t.startDate,
      end: t.endDate,
      title: `${t.name} · ${kind ? KIND_LABEL[kind] : "Away"}${t.halfDay ? " (½)" : ""}`,
      tone: kind ? KIND_TONE[kind] : "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
      icon: kind ? KIND_ICON[kind] : AWAY_ICON,
      // Its line in the legend: unpaid leave goes with "away", a religious holiday off with the religious holidays.
      group: !kind || kind === "unpaid" ? "away" : kind,
      tentative: t.status === "pending",
      details: [
        kind ? KIND_LABEL[kind] : "Away",
        t.halfDay ? "Half a day" : "",
        kind ? (t.status === "pending" ? "Waiting for approval" : statusLabel(kind, t.status)) : "",
        t.note ? `Note: ${t.note}` : "",
      ].filter(Boolean),
    });
  }

  // Birthdays and work anniversaries on a weekend move to the next working day (past a public day off too), with a
  // note saying when they really are. One on the weekend just before `from` can land inside the range, so the
  // years start from a few days earlier.
  const dayOff = new Set(holidays.filter((h) => h.region !== "us" && h.dayOff).map((h) => h.date));
  const shown = (day: string) => {
    if (!isWeekend(day)) return { day, note: "" };
    let next = addDays(day, 1);
    while (isWeekend(next) || dayOff.has(next)) next = addDays(next, 1);
    return { day: next, note: `It is on ${fmtShortDay(day)}, a weekend day: shown on the next working day.` };
  };
  const years = new Set([Number(addDays(from, -3).slice(0, 4)), Number(to.slice(0, 4))]);
  for (const u of users) {
    if (!inScope(u)) continue;
    for (const y of years) {
      if (u.birthDate) {
        const { day, note } = shown(sameDayIn(y, u.birthDate));
        if (day >= from && day <= to) {
          items.push({
            key: `b-${u.id}-${y}`,
            type: "birthday",
            start: day,
            end: day,
            title: `${u.name}'s birthday`,
            details: ["🎂 Say happy birthday!", note].filter(Boolean),
          });
        }
      }
      if (u.startedOn) {
        const { day, note } = shown(sameDayIn(y, u.startedOn));
        const count = y - Number(u.startedOn.slice(0, 4));
        if (count > 0 && day >= from && day <= to) {
          items.push({
            key: `a-${u.id}-${y}`,
            type: "anniversary",
            start: day,
            end: day,
            title: `${u.name} · ${count} ${count === 1 ? "year" : "years"}`,
            details: [`${count} ${count === 1 ? "year" : "years"} at the company.`, note].filter(Boolean),
          });
        }
      }
    }
  }

  const merged = mergeSameDays(items, allDayGoogle);
  for (const i of merged) {
    if (i.type !== "google") continue;
    const time = i.details?.[0]?.startsWith("Time: ") ? i.details[0].slice(6) : null;
    const busy = calendarOwner ? `${calendarOwner} · Busy` : "Busy";
    i.title = time && i.start === i.end ? `${time.slice(0, 5)} ${busy}` : busy;
  }
  return { items: merged, teams, narrowed };
}

// Which one is kept when two mean the same day: the local holiday first, then the religious one, the US one, Google.
const RANK: Partial<Record<CalendarItem["type"], number>> = { holiday: 0, religious: 1, "us-holiday": 2, google: 3 };
const FROM: Partial<Record<CalendarItem["type"], string>> = {
  holiday: "the local holidays",
  religious: "the religious holidays",
  "us-holiday": "the US holidays",
  google: "the company Google Calendar",
};

/**
 * One entry for a day that is on two calendars with the same meaning (Christmas, New Year's Day...): holidays and
 * all-day Google events on the same single day whose names share a meaningful word. The one kept says where else
 * the day is.
 */
function mergeSameDays(items: CalendarItem[], allDayGoogle: Set<string>): CalendarItem[] {
  const mergeable = (i: CalendarItem) => RANK[i.type] !== undefined && i.start === i.end && (i.type !== "google" || allDayGoogle.has(i.key));
  const kept: CalendarItem[] = [];
  const dropped = new Set<CalendarItem>();
  for (const i of items.filter(mergeable).sort((a, b) => RANK[a.type]! - RANK[b.type]!)) {
    const same = kept.find((k) => k.start === i.start && sameMeaning(k.title, i.title));
    if (!same) {
      kept.push(i);
      continue;
    }
    // A Google event's name stays hidden.
    same.details = [...(same.details ?? []), i.type === "google" ? `Also on ${FROM[i.type]}.` : `Also on ${FROM[i.type]}: ${i.title.replace(/^US: /, "")}.`];
    dropped.add(i);
  }
  return items.filter((i) => !dropped.has(i));
}

export type AwayEntry = {
  id: number;
  userId: number;
  name: string;
  teamId: number | null;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  status: TimeOffStatus;
  /** "out" when the viewer may only know the person is away, not why. */
  kind: TimeOffKind | "out";
  note: string | null;
};

/**
 * Who is away from `from` to `to`. Everyone sees who is out; the kind, the note and requests still waiting only
 * show for the person themselves and whoever approves for them (so sick leave stays private).
 */
export async function awayBetween(auth: Auth, from: string, to: string, teamOnly = false): Promise<AwayEntry[]> {
  const myTeams = myTeamIds(auth);
  const narrowed = teamOnly && myTeams.length > 0;
  const rows = await db
    .select({ t: schema.timeOff, u: { id: schema.users.id, name: schema.users.name, teamId: schema.users.teamId, role: schema.users.role } })
    .from(schema.timeOff)
    .innerJoin(schema.users, eq(schema.timeOff.userId, schema.users.id))
    .where(
      and(
        lte(schema.timeOff.startDate, to),
        gte(schema.timeOff.endDate, from),
        inArray(schema.timeOff.status, ["approved", "pending"]),
        narrowed ? inArray(schema.users.teamId, myTeams) : undefined,
      ),
    )
    .orderBy(asc(schema.timeOff.startDate), asc(schema.users.name));
  const out: AwayEntry[] = [];
  for (const { t, u } of rows) {
    const full = canManagePerson(auth, u);
    if (t.status === "pending" && !full) continue;
    out.push({
      id: t.id,
      userId: u.id,
      name: u.name,
      teamId: u.teamId,
      startDate: t.startDate,
      endDate: t.endDate,
      halfDay: t.halfDay,
      status: t.status,
      // A super admin's time off shows what it is to everyone (vacation, sick leave...); the note stays private.
      kind: full || u.role === "super_admin" ? t.kind : "out",
      note: full ? t.note : null,
    });
  }
  return out;
}
