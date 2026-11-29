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
  cancellable: boolean;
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

/** Who approved, rejected or withdrew a request, and why it was rejected: one small line. */
function Decision({ t }: { t: LeaveRequest }) {
  const rejected = t.status === "rejected";
  const verb = rejected ? "Rejected" : t.status === "cancelled" ? "Withdrawn" : "Approved";
  return (
    <p className={`flex items-start gap-1.5 text-xs ${rejected ? "text-red-700 dark:text-red-300" : "text-muted"}`}>
      <i className={`pi ${rejected ? "pi-times-circle" : "pi-user"} mt-0.5 text-[10px]`} aria-hidden />
      <span className="min-w-0">
        {t.decidedBy && (
          <>
            {verb} by <span className="font-medium">{t.decidedBy}</span>
          </>
        )}
        {rejected && t.decisionNote && (
          <>
            {t.decidedBy && " · "}
            Reason: {t.decisionNote}
          </>
        )}
      </span>
    </p>
  );
}

/**
 * Time off, newest first. Each request reads as one line: a calendar leaf with the dates, the kind and how long, the
 * exact dates, and the status (and Withdraw) on the right; who decided and the sick note under it.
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
  return (
    <ul className="divide-y divide-border">
      {items.map((t) => (
        <li
          key={t.id}
          className={`flex gap-4 px-5 py-3.5 transition-opacity has-data-pending:opacity-60 ${t.status === "cancelled" ? "opacity-60" : ""}`}
        >
          <DateLeaf t={t} />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-semibold">{KIND_LABEL[t.kind]}</span>
              <span className="text-muted">{t.halfDay && t.days <= 0.5 ? "Half day" : fmtDays(t.days)}</span>
            </p>
            <p className="text-xs text-muted tabular-nums">{fmtRange(t.startDate, t.endDate)}</p>
            {(t.decidedBy || (t.status === "rejected" && t.decisionNote)) && <Decision t={t} />}
            {t.documents && t.status === "approved" && (
              <div className="pt-0.5">
                <SickNotes timeOffId={t.id} documents={t.documents} canEdit />
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <RequestStatus id={t.id} kind={t.kind} status={t.status} cancellable={t.cancellable} />
            {decideFor && t.status === "pending" && <DecideButtons id={t.id} name={decideFor} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
