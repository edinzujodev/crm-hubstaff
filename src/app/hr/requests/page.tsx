import { and, desc, inArray, ne } from "drizzle-orm";
import { connection } from "next/server";
import { db, schema } from "@/db";
import { Avatar } from "@/components/avatar";
import { PersonLink } from "@/components/person-link";
import { fmtNum } from "@/components/balance-tiles";
import { DataGrid } from "@/components/data-grid";
import { HrSuspense, HrTabs } from "@/components/hr-tabs";
import Link from "next/link";
import { DecideButtons, KindBadge, StatusBadge } from "@/components/time-off";
import { TimeOffFormProvider, TimeOffRowMenu } from "@/components/time-off-entry";
import { pageGuard } from "@/lib/auth";
import { config } from "@/lib/config";
import { fmtLongDay, fmtRange, ymd } from "@/lib/days";
import { localDay } from "@/lib/format";
import { blockedBetween, daysOffBetween } from "@/lib/holidays";
import { managedPeople, waitingRequests } from "@/lib/hr";
import { canDecide, countDays } from "@/lib/time-off";
import { documentsFor } from "@/lib/time-off-documents";
import { SickNoteIcon } from "@/components/sick-notes";

/** The time-off list shows one status at a time; Active (approved, and recorded sick leave) unless asked. */
const FILTERS = [
  { key: "active", label: "Active", statuses: ["approved"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
  { key: "withdrawn", label: "Withdrawn", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: ["approved", "rejected", "cancelled"] },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

function StatusFilter({ active, counts }: { active: FilterKey; counts: Record<FilterKey, number> }) {
  const tab = (on: boolean) =>
    `flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  return (
    <nav className="flex flex-wrap items-center gap-0.5 rounded-lg border border-border p-0.5" aria-label="Show time off">
      {FILTERS.map((f) => (
        <Link
          key={f.key}
          href={f.key === "active" ? "/hr/requests" : `/hr/requests?show=${f.key}`}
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

/**
 * For team leaders and super admins: requests waiting for a decision, and the recent time off of the people they look
 * after (to change or cancel). Vacation days per person are on Balances.
 */
async function RequestsContent({ show }: { show: Promise<string | undefined> }) {
  await connection();
  const wanted = await show;
  const filter = FILTERS.find((f) => f.key === wanted) ?? FILTERS[0];
  const auth = await pageGuard("super_admin", "leader");
  const admin = auth.role === "super_admin";
  const today = localDay(new Date(), config.timeZone);
  const year = Number(today.slice(0, 4));
  const [waiting, people] = await Promise.all([waitingRequests(auth), managedPeople(auth)]);
  // A super admin also sees (and sets) their own days here.
  const everyone = admin
    ? await db
        .select({ id: schema.users.id, name: schema.users.name, teamId: schema.users.teamId, annual: schema.users.annualLeaveDays })
        .from(schema.users)
    : people.map((p) => ({ ...p, annual: null }));
  const ids = everyone.map((p) => p.id);
  const [rows, blocked] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(schema.timeOff)
          .where(
            and(
              inArray(schema.timeOff.userId, ids),
              ne(schema.timeOff.status, "pending"),
            ),
          )
          .orderBy(desc(schema.timeOff.startDate))
      : [],
    blockedBetween(today, ymd(year + 1, 12, 31)),
  ]);
  // Public holidays from the oldest time off on, so every row counts its days right.
  const daysOff = await daysOffBetween(
    rows.reduce((m, t) => (t.startDate < m ? t.startDate : m), ymd(year - 1, 1, 1)),
    ymd(year + 1, 12, 31),
  );
  const name = new Map(everyone.map((p) => [p.id, p.name]));
  const documents = await documentsFor(rows.filter((t) => t.kind === "sick").map((t) => t.id));
  // The last say on each time off: who cancelled it, or else who approved or rejected it. They may be outside the
  // people listed (a super admin, a lead above).
  const decidedBy = (t: (typeof rows)[number]) => (t.status === "cancelled" ? t.cancelledById : t.decidedById);
  const deciderIds = [...new Set(rows.map(decidedBy).filter((id): id is number => id !== null))];
  const deciders = new Map(
    deciderIds.length
      ? (await db.select({ id: schema.users.id, name: schema.users.name }).from(schema.users).where(inArray(schema.users.id, deciderIds))).map(
          (u) => [u.id, u.name],
        )
      : [],
  );
  const byId = new Map(everyone.map((p) => [p.id, p]));
  const counts = Object.fromEntries(
    FILTERS.map((f) => [f.key, rows.filter((r) => (f.statuses as readonly string[]).includes(r.status)).length]),
  ) as Record<FilterKey, number>;
  const shownRows = rows.filter((r) => (filter.statuses as readonly string[]).includes(r.status));
  // For changing someone's time off from the list at the bottom.
  const form = {
    me: { id: auth.user.id, name: auth.user.name },
    people: [],
    daysOff: [...daysOff],
    vacationLeft: 0,
    selfApproves: admin,
    today,
    blocked: blocked.map(({ startDate, endDate, reason }) => ({ startDate, endDate, reason })),
  };

  return (
    <>
    <HrTabs
      auth={auth}
      active="requests"
    >
        <DataGrid
          flush
          pageSize={10}
          empty="Nothing to approve right now."
          headers={["Person", "Dates", "Kind", { label: "Days", align: "right" }, "Note", "Asked"]}
          rows={waiting.map(({ request: t, person }) => ({
            key: t.id,
            cells: [
              <span key="p" className="flex items-center gap-2 font-medium">
                <Avatar name={person.name} userId={person.id} size="sm" />
                <PersonLink id={person.id} name={person.name} />
              </span>,
              <span key="d" className="whitespace-nowrap">
                {fmtRange(t.startDate, t.endDate)}
                {t.halfDay && <span className="text-muted"> · half day</span>}
              </span>,
              <KindBadge key="k" kind={t.kind} />,
              <span key="n" className="tabular-nums">
                {fmtNum(countDays(t, daysOff))}
              </span>,
              <span key="note" className="text-sm text-muted">
                {t.note || "—"}
              </span>,
              <span key="a" className="whitespace-nowrap text-xs text-muted">
                {fmtLongDay(localDay(t.createdAt, config.timeZone))}
              </span>,
            ],
            actions: <DecideButtons id={t.id} name={person.name} />,
          }))}
        />
    </HrTabs>

    {/* The history is a box of its own under the requests. */}
    <TimeOffFormProvider value={form}>
      <div className="card overflow-hidden">
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="text-base font-semibold">Time off</h2>
          <StatusFilter active={filter.key} counts={counts} />
        </div>
        <DataGrid
          flush
          pageSize={10}
          empty={filter.key === "all" ? "No time off yet." : `Nothing ${filter.label.toLowerCase()}.`}
          headers={["Person", "Dates", "Kind", { label: "Days", align: "right" }, "Status", "Decided by"]}
          rows={shownRows.map((t) => ({
            key: t.id,
            sort: [name.get(t.userId), t.startDate, t.kind, null, t.status, deciders.get(decidedBy(t) ?? -1) ?? ""],
            cells: [
              <span key="p" className="flex items-center gap-2 font-medium">
                <Avatar name={name.get(t.userId) ?? ""} userId={t.userId} size="sm" />
                <PersonLink id={t.userId} name={name.get(t.userId) ?? ""} />
              </span>,
              <span key="d" className="whitespace-nowrap">
                {fmtRange(t.startDate, t.endDate)}
                {t.halfDay && <span className="text-muted"> · half day</span>}
              </span>,
              <span key="k" className="flex items-center gap-2">
                <KindBadge kind={t.kind} />
                {t.kind === "sick" && t.status === "approved" && <SickNoteIcon documents={documents.get(t.id) ?? []} />}
              </span>,
              <span key="n" className="tabular-nums">
                {fmtNum(countDays(t, daysOff))}
              </span>,
              <StatusBadge key="s" status={t.status} kind={t.kind} />,
              <span key="by" className={decidedBy(t) ? "" : "text-muted"}>
                {decidedBy(t) && deciders.has(decidedBy(t)!) ? (
                  <PersonLink id={decidedBy(t)!} name={deciders.get(decidedBy(t)!)!} link={admin} />
                ) : (
                  "—"
                )}
              </span>,
            ],
            actions:
              t.status === "approved" && canDecide(auth, byId.get(t.userId) ?? { id: t.userId, teamId: null }) ? (
                <TimeOffRowMenu
                  t={{ ...t, name: name.get(t.userId) ?? "" }}
                  // Time off that is already over can't be taken back.
                  canWithdraw={t.endDate >= today}
                  sick={t.kind === "sick"}
                />
              ) : undefined,
          }))}
        />
      </div>
    </TimeOffFormProvider>
    </>
  );
}

export default function RequestsPage({ searchParams }: PageProps<"/hr/requests">) {
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Requests</h1>
      <HrSuspense>
        <RequestsContent show={searchParams.then((p) => (typeof p.show === "string" ? p.show : undefined))} />
      </HrSuspense>
    </div>
  );
}
