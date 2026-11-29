"use client";

import { useRouter } from "next/navigation";
import { OverlayPanel } from "primereact/overlaypanel";
import { useRef, useState, useTransition } from "react";
import { deleteTimeOffDocument } from "@/app/hr/actions";
import { useConfirm } from "@/components/confirm-modal";
import { Button } from "@/components/ui";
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
export function SickNoteIcon({ documents }: { documents: TimeOffDocument[] }) {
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

/** Several files: the paperclip opens a small list of them, each opening in a new tab. */
function SickNoteList({ documents }: { documents: TimeOffDocument[] }) {
  const panel = useRef<OverlayPanel>(null);
  return (
    <>
      <button
        type="button"
        onClick={(e) => panel.current?.toggle(e)}
        className="flex cursor-pointer items-center gap-0.5 rounded text-muted hover:text-foreground"
        title={`${documents.length} files: ${documents.map((d) => d.fileName).join(", ")}`}
        aria-label={`Show the ${documents.length} sick note files`}
        aria-haspopup
      >
        <i className="pi pi-paperclip text-xs" aria-hidden />
        <span className="text-[10px] tabular-nums">{documents.length}</span>
      </button>
      <OverlayPanel ref={panel} appendTo={typeof document === "undefined" ? undefined : document.body} pt={{ content: { className: "p-1" } }}>
        <p className="px-2 pb-1 pt-1.5 text-xs font-medium text-muted">Sick note</p>
        <ul className="min-w-56 max-w-80">
          {documents.map((d) => (
            <li key={d.id}>
              <a
                href={`/api/time-off/documents/${d.id}`}
                target="_blank"
                rel="noopener"
                onClick={() => panel.current?.hide()}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5"
              >
                <i className={`pi ${d.contentType === "application/pdf" ? "pi-file-pdf" : "pi-image"} text-muted`} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{d.fileName}</span>
                <span className="shrink-0 text-xs text-muted">{fmtSize(d.size)}</span>
              </a>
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
  return (
    <div className={`flex flex-wrap items-center gap-2 ${removing ? "opacity-60" : ""}`}>
      {documents.map((d) => (
        <span
          key={d.id}
          className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-surface py-1 pl-2 pr-1 text-xs"
        >
          <i className={`pi ${d.contentType === "application/pdf" ? "pi-file-pdf" : "pi-image"} text-muted`} aria-hidden />
          <a
            href={`/api/time-off/documents/${d.id}`}
            target="_blank"
            rel="noopener"
            className="max-w-48 truncate font-medium hover:underline"
            title={`Open ${d.fileName}`}
          >
            {d.fileName}
          </a>
          <span className="text-muted">{fmtSize(d.size)}</span>
          {canEdit && (
            <button
              type="button"
              onClick={() => void remove(d)}
              disabled={removing}
              aria-label={`Remove ${d.fileName}`}
              title="Remove"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted hover:bg-foreground/5 hover:text-red-600"
            >
              <i className="pi pi-times text-[10px]" aria-hidden />
            </button>
          )}
        </span>
      ))}
      {canEdit && !documents.length && (
        <span className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <i className="pi pi-exclamation-circle text-xs" aria-hidden />
          No sick note yet
        </span>
      )}
      {canEdit && (
        <Button
          type="button"
          size="small"
          outlined
          severity="secondary"
          icon="pi pi-paperclip"
          label={busy ? "Attaching…" : documents.length ? "Add another file" : "Attach sick note"}
          disabled={busy}
          onClick={pick}
        />
      )}
      {input}
      {confirmModal}
    </div>
  );
}
