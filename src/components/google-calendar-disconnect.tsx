"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui";
import { useConfirm } from "@/components/confirm-modal";
import { disconnectGoogleCalendar } from "@/app/hr/google-calendar/actions";
import { notify } from "@/lib/toast";

/** Disconnect the company Google Calendar, after asking. */
export function GoogleCalendarDisconnect({ email }: { email: string }) {
  const [busy, start] = useTransition();
  const [ask, confirmModal] = useConfirm();
  const disconnect = async () => {
    const sure = await ask({
      title: "Disconnect the calendar?",
      message: `Events from ${email} stop showing on the calendars. You can connect it again any time.`,
      confirmLabel: "Disconnect",
    });
    if (!sure) return;
    start(async () => {
      const r = await disconnectGoogleCalendar();
      notify(r.ok ? { message: "Google Calendar disconnected" } : { message: "Couldn't disconnect", detail: r.error, tone: "error" });
    });
  };
  return (
    <>
      <Button severity="secondary" outlined icon="pi pi-times" label={busy ? "Disconnecting…" : "Disconnect"} disabled={busy} onClick={() => void disconnect()} />
      {confirmModal}
    </>
  );
}
