import Link from "next/link";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, like, lt, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/db";
import { ActivityFilters, RANGES, type ActivityFilter } from "@/components/activity-filters";
import { Avatar } from "@/components/avatar";
import { HrSuspense, HrTabs } from "@/components/hr-tabs";
import { PersonLink } from "@/components/person-link";
import { pruneActivity } from "@/lib/activity";
import { AREAS, FIELDS, hrefFor, showValue, VERBS, type Names } from "@/lib/activity-text";
import { pageGuard } from "@/lib/auth";
import { config } from "@/lib/config";
import { fmtShortDay } from "@/lib/days";
import { localDay } from "@/lib/format";

const PAGE = 100;

type Row = typeof schema.activityLog.$inferSelect;

const time = new Intl.DateTimeFormat("en-GB", { timeZone: config.timeZone, hour: "2-digit", minute: "2-digit" });

/** "Today", "Yesterday" or "Mon 30/11/2026", for the day headings. */
function dayHeading(day: string, today: string) {
  if (day === today) return "Today";
  const y = new Date(`${today}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  if (day === y.toISOString().slice(0, 10)) return "Yesterday";
  return fmtShortDay(day);
}

/** The thing's name in the sentence: a link while it still exists. */
function Thing({ row }: { row: Row }) {
  const label = row.entityLabel ?? (row.entityId ? `#${row.entityId}` : "");
  const href = hrefFor(row.entityType, row.entityId, row.action);
  return href ? (
    <Link href={href} className="font-medium hover:underline">
      {label}
    </Link>
  ) : (
    <span className="font-medium">{label}</span>
  );
}

/** "Edin Z. changed the task Monthly report": the verb's {x} becomes the thing. */
function Sentence({ row, actor }: { row: Row; actor: { id: number; name: string } | null }) {
  const verb = VERBS[row.action] ?? row.action;
  const [before, after] = verb.split("{x}");
  const starts = verb.startsWith("Someone");
  return (
    <p className="text-sm">
      {!starts && (actor ? <PersonLink id={actor.id} name={actor.name} className="font-semibold" /> : <span className="font-semibold">The app</span>)}
      {!starts && " "}
      {before}
      {after !== undefined && <Thing row={row} />}
      {after}
    </p>
  );
}

/** One line per changed field: "Due date 03/12/2026 → 05/12/2026". */
function ChangeList({ changes, names }: { changes: NonNullable<Row["changes"]>; names: Names }) {
  const entries = Object.entries(changes);
  if (!entries.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-muted">
      {entries.map(([key, v]) => {
        const field = FIELDS[key] ?? { label: key };
        if (v === "changed") {
          return (
            <li key={key}>
              <span className="text-foreground/80">{field.label}</span> changed
            </li>
          );
        }
        const [a, b] = v;
        return (
          <li key={key} className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-foreground/80">{field.label}</span>
            {a !== null && (
              <>
                <span className="line-through decoration-foreground/30">{showValue(field.kind, a, names)}</span>
                {b !== null && <span aria-label="to">→</span>}
              </>
            )}
            {b !== null && <span className="font-medium text-foreground">{showValue(field.kind, b, names)}</span>}
            {b === null && a !== null && key !== "left" && <span>→ —</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** The names behind the ids in the shown rows' changes (assignee, team, client…), in one query per kind. */
async function namesFor(rows: Row[]): Promise<Names> {
  const want: Record<keyof Names, Set<number>> = { user: new Set(), team: new Set(), client: new Set(), project: new Set(), task: new Set() };
  for (const r of rows) {
    for (const [key, v] of Object.entries(r.changes ?? {})) {
      const kind = FIELDS[key]?.kind;
      if (v === "changed" || !kind) continue;
      for (const side of v) {
        if (side === null) continue;
        if (kind === "users") for (const id of side as number[]) want.user.add(id);
        else if (kind in want) want[kind as keyof Names].add(Number(side));
      }
    }
  }
  const load = async (ids: Set<number>, table: typeof schema.users | typeof schema.teams | typeof schema.clients | typeof schema.projects) =>
    ids.size
      ? new Map((await db.select({ id: table.id, v: table.name }).from(table as typeof schema.users).where(inArray(table.id, [...ids]))).map((r) => [r.id, r.v]))
      : new Map<number, string>();
  const tasks = want.task.size
    ? new Map(
        (await db.select({ id: schema.tasks.id, v: schema.tasks.title }).from(schema.tasks).where(inArray(schema.tasks.id, [...want.task]))).map((r) => [r.id, r.v]),
      )
    : new Map<number, string>();
  const [user, team, client, project] = await Promise.all([
    load(want.user, schema.users),
    load(want.team, schema.teams),
    load(want.client, schema.clients),
    load(want.project, schema.projects),
  ]);
  return { user, team, client, project, task: tasks };
}

async function ActivityContent({ params }: { params: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const auth = await pageGuard("super_admin");
  const p = await params;
  const one = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  const filter: ActivityFilter = {
    who: /^\d+$/.test(one("who")) ? one("who") : "",
    area: AREAS.some((a) => a.key === one("area")) ? one("area") : "",
    range: RANGES.some((r) => r.key === one("range")) ? one("range") : "30",
    q: one("q").slice(0, 100),
  };
  const before = /^\d+$/.test(one("before")) ? Number(one("before")) : null;

  await pruneActivity();

  const where: (SQL | undefined)[] = [];
  if (filter.who) where.push(eq(schema.activityLog.actorId, Number(filter.who)));
  const area = AREAS.find((a) => a.key === filter.area);
  if (area) where.push(or(...area.prefixes.map((x) => like(schema.activityLog.action, `${x}%`))));
  if (filter.range !== "all") where.push(gte(schema.activityLog.at, sql`now() - ${`${filter.range} days`}::interval`));
  if (filter.q) where.push(ilike(schema.activityLog.entityLabel, `%${filter.q.replace(/[%_\\]/g, "\\$&")}%`));
  if (before) where.push(lt(schema.activityLog.id, before));

  const [rows, people] = await Promise.all([
    db
      .select()
      .from(schema.activityLog)
      .where(and(...where))
      .orderBy(desc(schema.activityLog.id))
      .limit(PAGE + 1),
    db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).orderBy(asc(schema.users.name)),
  ]);
  const more = rows.length > PAGE;
  const shown = rows.slice(0, PAGE);
  const names = await namesFor(shown);
  const actorName = new Map(people.map((u) => [u.id, u.name]));
  const today = localDay(new Date(), config.timeZone);

  // Rows grouped by day, newest first.
  const days: { day: string; rows: Row[] }[] = [];
  for (const r of shown) {
    const day = localDay(r.at, config.timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(r);
  }
  const olderHref = () => {
    const q = new URLSearchParams();
    for (const k of ["who", "area", "range", "q"] as const) if (p[k] && typeof p[k] === "string") q.set(k, p[k] as string);
    q.set("before", String(shown.at(-1)!.id));
    return `/hr/activity?${q}`;
  };
  const filtered = !!(filter.who || filter.area || filter.q);

  return (
    <HrTabs auth={auth} active="activity" toolbar={<ActivityFilters value={filter} people={people} areas={AREAS} />}>
      {!shown.length ? (
        <p className="px-4 py-10 text-center text-sm text-muted">
          {filtered ? "Nothing matches these filters." : "Nothing recorded in this period yet."}
          {filtered && (
            <>
              {" "}
              <Link href="/hr/activity" className="font-medium text-foreground hover:underline">
                Clear filters
              </Link>
            </>
          )}
        </p>
      ) : (
        <div>
          {days.map((d) => (
            <section key={d.day}>
              <h3 className="sticky top-14 z-[1] border-b border-border bg-surface/95 px-4 py-1.5 text-xs font-semibold text-muted backdrop-blur">
                {dayHeading(d.day, today)}
              </h3>
              <ul className="divide-y divide-border">
                {d.rows.map((r) => {
                  const actor = r.actorId !== null && actorName.has(r.actorId) ? { id: r.actorId, name: actorName.get(r.actorId)! } : null;
                  const warn = r.action === "auth.blocked" || r.action === "auth.not_approved" || r.action === "auth.too_many_codes" || r.action === "user.block";
                  return (
                    <li key={r.id} className="flex gap-3 px-4 py-2.5">
                      <span className="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-muted">{time.format(r.at)}</span>
                      <span className="shrink-0">
                        {actor ? (
                          <Avatar name={actor.name} userId={actor.id} size="sm" />
                        ) : (
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-full ${warn ? "bg-red-500/10 text-red-600" : "bg-foreground/5 text-muted"}`}
                            aria-hidden
                          >
                            <i className={`pi ${warn ? "pi-exclamation-triangle" : "pi-cog"} text-xs`} />
                          </span>
                        )}
                      </span>
                      <div className={`min-w-0 flex-1 ${warn ? "[&>p]:text-red-700 dark:[&>p]:text-red-300" : ""}`}>
                        <Sentence row={r} actor={actor} />
                        {r.changes && <ChangeList changes={r.changes} names={names} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {more && (
            <div className="border-t border-border px-4 py-3 text-center">
              <Link href={olderHref()} className="text-sm font-medium hover:underline" scroll={false}>
                Show older
              </Link>
            </div>
          )}
        </div>
      )}
    </HrTabs>
  );
}

/** Who did what and when across the app (sign-ins, people, teams, tasks, clients, settings). Super admins only. */
export default function ActivityPage({ searchParams }: PageProps<"/hr/activity">) {
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Activity</h1>
      <HrSuspense toolbar rows={10}>
        <ActivityContent params={searchParams} />
      </HrSuspense>
    </div>
  );
}
