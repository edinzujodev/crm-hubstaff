"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
} from "react";
import { Button } from "@/components/ui";
import { Modal } from "@/components/modal";
import { fmtDays, fmtRange } from "@/lib/days";
import { KIND_LABEL, statusLabel, type TimeOffStatus } from "@/lib/leave-days";
import { RowMenu, type RowMenuItem } from "@/components/row-menu";
import { useAttachSickNote } from "@/components/sick-notes";
import {
  TimeOffForm,
  type TimeOffEdit,
  type TimeOffFormContext,
} from "@/components/time-off";

/**
 * What the change form needs (holidays, blocked days, who is signed in), given once for a whole page so every
 * entry on it can open the form.
 */
const FormContext = createContext<TimeOffFormContext | null>(null);

export function TimeOffFormProvider({
  value,
  children,
}: {
  value: TimeOffFormContext;
  children: React.ReactNode;
}) {
  return <FormContext.Provider value={value}>{children}</FormContext.Provider>;
}

/** Time off that the viewer may change. */
export type ManagedTimeOff = TimeOffEdit & {
  status: TimeOffStatus;
  days?: number;
};

/**
 * The window for one person's time off: what it is, then Change. Changing someone else's sends them a notification.
 */
function ManageTimeOff({
  t,
  startEditing,
  onClose,
}: {
  t: ManagedTimeOff;
  startEditing: boolean;
  onClose: () => void;
}) {
  const form = useContext(FormContext);
  const [editing, setEditing] = useState(startEditing);
  const own = form?.me.id === t.userId;

  if (editing && form) {
    return (
      <Modal
        title={`Change ${own ? "your" : `${t.name}'s`} time off`}
        onClose={onClose}
      >
        <TimeOffForm {...form} editing={t} onDone={onClose} />
      </Modal>
    );
  }
  return (
    <Modal title={`${t.name} · ${KIND_LABEL[t.kind]}`} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">Dates</dt>
        <dd>
          {fmtRange(t.startDate, t.endDate)}
          {t.halfDay && <span className="text-muted"> · half day</span>}
          {t.days !== undefined && (
            <span className="text-muted"> · {fmtDays(t.days)}</span>
          )}
        </dd>
        <dt className="text-muted">Status</dt>
        <dd>{statusLabel(t.kind, t.status)}</dd>
        {t.note && (
          <>
            <dt className="text-muted">Note</dt>
            <dd className="whitespace-pre-wrap">{t.note}</dd>
          </>
        )}
      </dl>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-xs text-muted">
          {own ? "" : `${t.name} is notified of any change.`}
        </span>
        <span className="flex gap-2">
          {form && (
            <Button
              type="button"
              icon="pi pi-pencil"
              label="Change"
              onClick={() => setEditing(true)}
            />
          )}
        </span>
      </div>
    </Modal>
  );
}

/** A day of someone's time off in the Time off grid, as a button that opens it. */
export function GridEntryButton({
  t,
  title,
  className,
}: {
  t: ManagedTimeOff;
  title: string;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        title={title}
        aria-label={title}
        onClick={() => setOpen(true)}
        className={`${className} cursor-pointer hover:brightness-110 focus-visible:outline-2`}
      />
      {open && <ManageTimeOff t={t} startEditing={false} onClose={close} />}
    </>
  );
}

/**
 * The ⋯ menu at the end of a time-off row on HR → Requests: Change and, for sick leave, Attach sick note. One small
 * button per row instead of a row of buttons.
 */
export function TimeOffRowMenu({ t, sick }: { t: ManagedTimeOff; sick: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const note = useAttachSickNote(t.id);
  const items: RowMenuItem[] = [
    { label: "Change", icon: "pi pi-pencil", onSelect: () => setOpen(true) },
    ...(sick ? [{ label: note.busy ? "Attaching…" : "Attach sick note", icon: "pi pi-paperclip", onSelect: note.pick }] : []),
  ];
  return (
    <>
      <RowMenu label={`Actions for ${t.name}'s ${KIND_LABEL[t.kind].toLowerCase()}`} items={items} />
      {open && <ManageTimeOff t={t} startEditing onClose={close} />}
      {note.input}
    </>
  );
}
