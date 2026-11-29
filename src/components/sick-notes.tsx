"use client";

import { useRouter } from "next/navigation";
import { OverlayPanel } from "primereact/overlaypanel";
import { useRef, useState, useTransition } from "react";
import { deleteTimeOffDocument } from "@/app/hr/actions";
import { useConfirm } from "@/components/confirm-modal";
import type { TimeOffDocument } from "@/lib/time-off-documents";
import { notify } from "@/lib/toast";

const MAX_BYTES = 8 * 1024 * 1024;

const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/**
 * Attaching a file to sick leave: `pick()` opens the file chooser; `input` (hidden) must be rendered somewhere.
 * The page refreshes once the file is stored.
 */
export function useAttachSickNote(timeOffId: number) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    if (file.size > MAX_BYTES) {
      notify({ message: "That file is too big", detail: "8 MB at most.", tone: "error" });
      return;
    }
    setBusy(true);
    try {
      const data = new FormData();
      data.set("file", file);
      const res = await fetch(`/api/time-off/${timeOffId}/documents`, { method: "POST", body: data });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        notify({ message: "Couldn't attach the file", detail: body.error ?? "Try again.", tone: "error" });
        return;
      }
      notify({ message: "Sick note attached" });
      router.refresh();
    } catch {
      notify({ message: "Couldn't attach the file", detail: "Check your connection and try again.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const input = (
    <input
      ref={ref}
      type="file"
      accept="application/pdf,image/jpeg,image/png,image/webp"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void upload(file);
      }}
    />
  );
  return { pick: () => ref.current?.click(), busy, input };
}

/**
 * A paperclip next to sick leave in a table: amber when no sick note has been handed in yet, otherwise a link that
 * opens the note (the first one when there are several; the tooltip names them all).
 */
export function SickNoteIcon({ documents, onRemove }: { documents: TimeOffDocument[]; onRemove?: (d: TimeOffDocument) => void }) {
  if (onRemove && documents.length) return <SickNoteList documents={documents} onRemove={onRemove} />;
  if (!documents.length) {
    return (
      <span
        className="flex items-center text-amber-600 dark:text-amber-400"
        title="No sick note yet"
        role="img"
        aria-label="No sick note yet"
      >
        <i className="pi pi-paperclip text-xs" aria-hidden />
        <i className="pi pi-exclamation-circle -ml-0.5 text-[9px]" aria-hidden />
      </span>
    );
  }
  if (documents.length === 1) {
    const d = documents[0];
    return (
      <a
        href={`/api/time-off/documents/${d.id}`}
        target="_blank"
        rel="noopener"
        className="flex items-center rounded text-muted hover:text-foreground"
        title={`Sick note: ${d.fileName}`}
        aria-label={`Open sick note ${d.fileName}`}
      >
        <i className="pi pi-paperclip text-xs" aria-hidden />
      </a>
    );
  }
  return <SickNoteList documents={documents} />;
}

/**
 * The paperclip opens a small list of the files, each opening in a new tab. With `onRemove` (also for a single file)
 * each row gets a cross to remove it.
 */
function SickNoteList({ documents, onRemove }: { documents: TimeOffDocument[]; onRemove?: (d: TimeOffDocument) => void }) {
  const panel = useRef<OverlayPanel>(null);
  const many = documents.length > 1;
  return (
    <>
      <button
        type="button"
        onClick={(e) => panel.current?.toggle(e)}
        className="flex cursor-pointer items-center gap-0.5 rounded text-muted hover:text-foreground"
        title={many ? `${documents.length} files: ${documents.map((d) => d.fileName).join(", ")}` : `Sick note: ${documents[0].fileName}`}
        aria-label={many ? `Show the ${documents.length} sick note files` : "Show the sick note"}
        aria-haspopup
      >
        <i className="pi pi-paperclip text-xs" aria-hidden />
        {many && <span className="text-[10px] tabular-nums">{documents.length}</span>}
      </button>
      <OverlayPanel ref={panel} appendTo={typeof document === "undefined" ? undefined : document.body} pt={{ content: { className: "p-1" } }}>
        <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-muted">Sick note</p>
        <ul className="min-w-56 max-w-80">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-1">
              <a
                href={`/api/time-off/documents/${d.id}`}
                target="_blank"
                rel="noopener"
                onClick={() => panel.current?.hide()}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5"
              >
                <i className={`pi ${d.contentType === "application/pdf" ? "pi-file-pdf" : "pi-image"} text-muted`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{d.fileName}</span>
                <span className="shrink-0 text-xs text-muted">{fmtSize(d.size)}</span>
              </a>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => {
                    panel.current?.hide();
                    onRemove(d);
                  }}
                  aria-label={`Remove ${d.fileName}`}
                  title="Remove"
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-foreground/5 hover:text-red-600"
                >
                  <i className="pi pi-times text-[10px]" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      </OverlayPanel>
    </>
  );
}

/**
 * The files attached to sick leave (a doctor's note), each opening in a new tab, and with `canEdit` a button to attach
 * another and a cross to remove one.
 */
export function SickNotes({
  timeOffId,
  documents,
  canEdit,
}: {
  timeOffId: number;
  documents: TimeOffDocument[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const { pick, busy, input } = useAttachSickNote(timeOffId);
  const [removing, startRemoving] = useTransition();
  const [ask, confirmModal] = useConfirm();

  async function remove(doc: TimeOffDocument) {
    const sure = await ask({ title: "Remove this file?", message: `${doc.fileName} is deleted.`, confirmLabel: "Remove" });
    if (!sure) return;
    startRemoving(async () => {
      const r = await deleteTimeOffDocument(doc.id);
      notify(r.ok ? { message: "File removed" } : { message: "Couldn't remove the file", detail: r.error, tone: "error" });
      if (r.ok) router.refresh();
    });
  }

  if (!canEdit && !documents.length) return null;
  const missing = !documents.length;
  return (
    <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs ${removing ? "opacity-60" : ""}`}>
      <SickNoteIcon documents={documents} onRemove={canEdit && !removing ? (d) => void remove(d) : undefined} />
      {missing && <span className="font-medium text-amber-700 dark:text-amber-400">No sick note yet</span>}
      {canEdit && (
        <button
          type="button"
          onClick={pick}
          disabled={busy}
          className="flex cursor-pointer items-center gap-1 font-medium text-primary hover:underline disabled:cursor-default disabled:opacity-60"
        >
          <i className="pi pi-plus text-[9px]" aria-hidden />
          {busy ? "Attaching…" : missing ? "Attach" : "Add file"}
        </button>
      )}
      {input}
      {confirmModal}
    </div>
  );
}
