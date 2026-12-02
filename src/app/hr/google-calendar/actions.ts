"use server";

import { requireRole } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { calendarConnection, removeCalendarConnection } from "@/lib/google-calendar";
import { run, type Result } from "@/lib/result";

/** Stop showing the company Google Calendar, and give the app's access back to Google. */
export async function disconnectGoogleCalendar(): Promise<Result> {
  return run(async () => {
    const auth = await requireRole("super_admin");
    const c = await calendarConnection();
    if (!c) return undefined;
    await removeCalendarConnection();
    await logActivity({ action: "settings.google_calendar_disconnect", type: "settings", label: c.email, actorId: auth.user.id });
    return undefined;
  });
}
