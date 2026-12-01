import { SickNotes } from "@/components/sick-notes";
import { DecideButtons, RequestStatus } from "@/components/time-off";
import type { TimeOffDocument } from "@/lib/time-off-documents";
import { fmtDays, fmtRange } from "@/lib/days";
import { KIND_LABEL, type TimeOffKind, type TimeOffStatus } from "@/lib/leave-days";

export type LeaveRequest = {
  id: number;
  kind: TimeOffKind;
  status: TimeOffStatus;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  /** Leave days it takes (working days, half days as 0.5). */
  days: number;
  decisionNote: string | null;
  /** Who approved, rejected or withdrew it (null: nobody else, e.g. sick leave or the person's own entry). */
  decidedBy: string | null;
  /** Sick leave only: the files attached to it (a sick note). */
  documents?: TimeOffDocument[];
};

/** A small tinted calendar leaf per kind: the month(s) on top, the day(s) under it. */
const KIND_LEAF: Record<TimeOffKind, string> = {
  vacation: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  sick: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  personal: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  unpaid: "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  religious: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function DateLeaf({ t }: { t: LeaveRequest }) {
  const m1 = MONTHS[Number(t.startDate.slice(5, 7)) - 1];
  const m2 = MONTHS[Number(t.endDate.slice(5, 7)) - 1];
  const d1 = Number(t.startDate.slice(8, 10));
  const d2 = Number(t.endDate.slice(8, 10));
  const oneDay = t.startDate === t.endDate;
  return (
    <div className={`flex w-16 shrink-0 flex-col items-center justify-center rounded-lg py-1.5 ${KIND_LEAF[t.kind]}`} aria-hidden>
      <span className="text-[10px] font-semibold uppercase tracking-wide">{m1 === m2 ? m1 : `${m1}–${m2}`}</span>
      <span className="text-base font-semibold leading-tight tabular-nums">{oneDay ? d1 : `${d1}–${d2}`}</span>
    </div>
  );
}

/** The columns: the request, its sick note, who decided, why it was rejected, and the status (or the decide buttons). */
const COLUMNS = "md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)_15rem] md:items-center md:gap-4";

/** A cell's name, shown in front of it only on a phone, where the columns stack. */
function CellLabel({ children }: { children: string }) {
  return <span className="mr-1.5 text-muted md:hidden">{children}:</span>;
}

const none = <span className="text-muted">—</span>;

/**
 * Time off, newest first, one row per request in columns: a calendar leaf with the kind, how long and the exact
 * dates; the sick note; who approved, rejected or withdrew it; the reason for a rejection; and the status on the right.
 * On a phone the columns stack under the request.
 */
export function LeaveRequests({
  items,
  empty = "You haven't asked for any time off yet.",
  decideFor,
}: {
  items: LeaveRequest[];
  empty?: string;
  /** The person's name, when the viewer approves their time off: waiting requests get Approve and Reject. */
  decideFor?: string;
}) {
  if (!items.length) {
    return <p className="px-5 py-6 text-sm text-muted">{empty}</p>;
  }
  const hasSick = items.some((t) => t.documents);
  return (
    <div>
      <div className={`hidden border-b border-border px-5 py-2 text-xs font-medium text-muted ${COLUMNS}`} aria-hidden>
        <span>Request</span>
        <span>{hasSick ? "Sick note" : ""}</span>
        <span>Decided by</span>
        <span>Reason</span>
        <span className="text-right">Status</span>
      </div>
      <ul className="divide-y divide-border">
        {items.map((t) => (
          <li
            key={t.id}
            className={`space-y-2 px-5 py-3.5 text-xs transition-opacity has-data-pending:opacity-60 md:space-y-0 ${COLUMNS} ${t.status === "cancelled" ? "opacity-60" : ""}`}
          >
            <div className="flex min-w-0 items-center gap-4">
              <DateLeaf t={t} />
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-semibold">{KIND_LABEL[t.kind]}</span>
                  <span className="text-muted">{t.halfDay && t.days <= 0.5 ? "Half day" : fmtDays(t.days)}</span>
                </p>
                <p className="text-muted tabular-nums">{fmtRange(t.startDate, t.endDate)}</p>
              </div>
            </div>
            <div className={`min-w-0 ${t.documents && t.status === "approved" ? "" : "max-md:hidden"}`}>
              {t.documents && t.status === "approved" ? <SickNotes timeOffId={t.id} documents={t.documents} canEdit /> : none}
            </div>
            <div className={`min-w-0 ${t.decidedBy ? "" : "max-md:hidden"}`}>
              <CellLabel>Decided by</CellLabel>
              {t.decidedBy ? <span className="font-medium">{t.decidedBy}</span> : none}
            </div>
            <div className={`min-w-0 break-words ${t.status === "rejected" && t.decisionNote ? "" : "max-md:hidden"}`}>
              <CellLabel>Reason</CellLabel>
              {t.status === "rejected" && t.decisionNote ? t.decisionNote : none}
            </div>
            <div className="flex md:justify-end">
              {/* A waiting request the viewer can decide shows only its buttons; they say what it waits for. */}
              {decideFor && t.status === "pending" ? (
                <DecideButtons id={t.id} name={decideFor} />
              ) : (
                <RequestStatus kind={t.kind} status={t.status} />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
