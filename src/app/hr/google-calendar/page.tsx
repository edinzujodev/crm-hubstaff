import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { GoogleCalendarDisconnect } from "@/components/google-calendar-disconnect";
import { HrSuspense, HrTabs } from "@/components/hr-tabs";
import { pageGuard } from "@/lib/auth";
import { config } from "@/lib/config";
import { addDays } from "@/lib/days";
import { fmtDateTime, localDay } from "@/lib/format";
import { calendarConnection, googleEventsBetween } from "@/lib/google-calendar";

const ERRORS: Record<string, string> = {
  cancelled: "Connecting was cancelled.",
  failed: "Google didn't hand over access. Try again.",
  unverified: "That Google account's email isn't verified.",
  no_access: "Access to the calendar wasn't allowed. Try again and tick the box for Google Calendar.",
  domain: "That Google account isn't on the company's domain.",
};

/** The company Google Calendar (super admins): connect one Google account, whose events everyone then sees. */
async function GoogleCalendarContent({ search }: { search: Promise<{ connected?: string; error?: string }> }) {
  await connection();
  const auth = await pageGuard("super_admin");
  const { connected, error } = await search;
  const c = await calendarConnection();
  const today = localDay(new Date(), config.timeZone);
  // A quick check that Google still answers, with what is coming up in the next two weeks.
  const check = c ? await googleEventsBetween(today, addDays(today, 13)) : null;
  const by = c ? await db.query.users.findFirst({ where: eq(schema.users.id, c.connectedById), columns: { name: true } }) : null;

  return (
    <HrTabs auth={auth} active="google-calendar" padded>
      <div className="max-w-2xl space-y-4">
        <p className="text-sm text-muted">
          Connect one Google account, and the events in its main calendar show for everyone: on the Calendar page, in the dashboard&apos;s company
          calendar and on the HR calendar. The app can only read the calendar, never change it. Private events and events the account declined
          are left out.
        </p>
        {connected && c && (
          <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">
            <i className="pi pi-check-circle mr-1.5 text-xs" aria-hidden />
            Connected. Its events now show on the calendars.
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            {ERRORS[error] ?? ERRORS.failed}
          </p>
        )}
        {c ? (
          <div className="space-y-3 rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="flex items-center gap-2 font-medium">
                  <i className="pi pi-google text-sm" aria-hidden />
                  {c.email}
                </p>
                <p className="text-xs text-muted">
                  Connected {fmtDateTime(new Date(c.connectedAt), config.timeZone)}
                  {by ? ` by ${by.name}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <a href="/api/auth/google-calendar" className="p-button p-button-secondary p-button-outlined p-button-sm no-underline">
                  <i className="pi pi-refresh mr-2 text-xs" aria-hidden />
                  Reconnect
                </a>
                <GoogleCalendarDisconnect email={c.email} />
              </div>
            </div>
            {check?.error ? (
              <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {check.error}
              </p>
            ) : (
              <p className="text-sm text-muted">
                Working: {check!.events.length} {check!.events.length === 1 ? "event" : "events"} in the next two weeks. New events show within about five
                minutes.
              </p>
            )}
          </div>
        ) : (
          <a href="/api/auth/google-calendar" className="p-button no-underline">
            <i className="pi pi-google mr-2" aria-hidden />
            Connect Google Calendar
          </a>
        )}
      </div>
    </HrTabs>
  );
}

export default function GoogleCalendarPage({ searchParams }: PageProps<"/hr/google-calendar">) {
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Google Calendar</h1>
      <HrSuspense>
        <GoogleCalendarContent search={searchParams as Promise<{ connected?: string; error?: string }>} />
      </HrSuspense>
    </div>
  );
}
