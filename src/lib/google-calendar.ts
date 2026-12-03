import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { config } from "@/lib/config";
import { addDays } from "@/lib/days";
import { localDay } from "@/lib/format";

/**
 * The company Google Calendar: one super admin connects their Google account once (read-only), and its events show
 * on every calendar in the app. The connection (with the refresh token) is kept in app_state, like Hubstaff's.
 */
const KEY = "google_calendar";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";

export type CalendarConnection = { email: string; refreshToken: string; connectedById: number; connectedAt: string };

export async function calendarConnection(): Promise<CalendarConnection | null> {
  const row = await db.query.appState.findFirst({ where: eq(schema.appState.key, KEY) });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as CalendarConnection;
  } catch {
    return null;
  }
}

export async function saveCalendarConnection(c: CalendarConnection) {
  const now = new Date();
  await db
    .insert(schema.appState)
    .values({ key: KEY, value: JSON.stringify(c), updatedAt: now })
    .onConflictDoUpdate({ target: schema.appState.key, set: { value: JSON.stringify(c), updatedAt: now } });
  token = null;
  cache.clear();
}

/** Forgets the connection and tells Google to drop the app's access. */
export async function removeCalendarConnection() {
  const c = await calendarConnection();
  await db.delete(schema.appState).where(eq(schema.appState.key, KEY));
  token = null;
  cache.clear();
  if (c) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(c.refreshToken)}`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(
      () => undefined,
    );
  }
}

// The access token lives about an hour; it is kept in memory and fetched again when it runs out.
let token: { value: string; expires: number; for: string } | null = null;

async function accessToken(c: CalendarConnection): Promise<string> {
  if (token && token.for === c.refreshToken && token.expires > Date.now() + 60_000) return token.value;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: c.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(5000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(body.error === "invalid_grant" ? "Google no longer accepts the connection. Connect the calendar again." : "Couldn't reach Google.");
  }
  token = { value: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000, for: c.refreshToken };
  return token.value;
}

export type GoogleEvent = {
  id: string;
  title: string;
  /** Local days (the company's time zone), last day included. */
  start: string;
  end: string;
  /** "HH:MM" local time; null for an all-day event. */
  startTime: string | null;
  endTime: string | null;
  location: string | null;
  description: string | null;
};

type ApiEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  visibility?: string;
  eventType?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

const hhmm = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: config.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

/** Plain text from Google's description, which may hold HTML. */
const plain = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim()
    .slice(0, 500);

function toEvent(e: ApiEvent): GoogleEvent | null {
  // Not shown: cancelled events, private ones, ones the calendar's owner declined, and Google's own working-location
  // and focus-time blocks.
  if (e.status === "cancelled" || e.visibility === "private" || e.visibility === "confidential") return null;
  if (e.eventType && e.eventType !== "default" && e.eventType !== "outOfOffice") return null;
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  if (e.start?.date && e.end?.date) {
    // All day: Google's end date is the day after.
    const end = addDays(e.end.date, -1);
    return { id: e.id, title: e.summary || "(No title)", start: e.start.date, end: end < e.start.date ? e.start.date : end, startTime: null, endTime: null, location: e.location || null, description: e.description ? plain(e.description) : null };
  }
  if (!e.start?.dateTime || !e.end?.dateTime) return null;
  const [s, f] = [new Date(e.start.dateTime), new Date(e.end.dateTime)];
  // Ends at midnight: it belongs to the day before.
  const endDay = localDay(new Date(f.getTime() - 1), config.timeZone);
  const startDay = localDay(s, config.timeZone);
  return {
    id: e.id,
    title: e.summary || "(No title)",
    start: startDay,
    end: endDay < startDay ? startDay : endDay,
    startTime: hhmm(s),
    endTime: hhmm(f),
    location: e.location || null,
    description: e.description ? plain(e.description) : null,
  };
}

// Events per stretch of days, kept for a few minutes so every page view doesn't ask Google again.
const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; events: GoogleEvent[] }>();

/**
 * The connected calendar's events from `from` to `to` (local days). Empty when nothing is connected. When Google
 * can't be reached, the last events fetched for the stretch are used, with the error.
 */
export async function googleEventsBetween(from: string, to: string): Promise<{ events: GoogleEvent[]; error?: string }> {
  const c = await calendarConnection();
  if (!c) return { events: [] };
  const key = `${c.email}|${from}|${to}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return { events: hit.events };
  try {
    let access = await accessToken(c);
    let retried = false;
    const events: GoogleEvent[] = [];
    let pageToken: string | undefined;
    for (;;) {
      const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
      url.search = new URLSearchParams({
        // A day either side, so time zones can't cut anything off; the local days are checked below.
        timeMin: new Date(`${addDays(from, -1)}T00:00:00Z`).toISOString(),
        timeMax: new Date(`${addDays(to, 2)}T00:00:00Z`).toISOString(),
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "2500",
        ...(pageToken ? { pageToken } : {}),
      }).toString();
      const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(8000) });
      // 401: the access token kept in memory is no longer good (Google can drop one before its hour is up). Get a
      // new one and ask again, once.
      if (res.status === 401 && !retried) {
        retried = true;
        token = null;
        access = await accessToken(c);
        continue;
      }
      if (!res.ok) {
        // Google says why: the API turned off for the app's Google Cloud project is the usual one.
        const why = res.status === 403 ? await res.json().catch(() => null) : null;
        const disabled = JSON.stringify(why ?? "").includes("SERVICE_DISABLED") || JSON.stringify(why ?? "").includes("accessNotConfigured");
        throw new Error(
          disabled
            ? "The Google Calendar API is turned off for the app's Google Cloud project. Turn it on in Google Cloud Console → APIs & Services → Library → Google Calendar API → Enable, then wait a few minutes."
            : res.status === 403
              ? "Google refused access to the calendar. Try disconnecting and connecting it again."
              : res.status === 401
                ? "Google no longer accepts the connection. Connect the calendar again."
                : `Google answered ${res.status}.`,
        );
      }
      const body = (await res.json()) as { items?: ApiEvent[]; nextPageToken?: string };
      for (const item of body.items ?? []) {
        const e = toEvent(item);
        if (e && e.start <= to && e.end >= from) events.push(e);
      }
      pageToken = body.nextPageToken;
      if (!pageToken) break;
    }
    if (cache.size > 50) cache.clear();
    cache.set(key, { at: Date.now(), events });
    return { events };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    // A warning, not an error: the calendar still shows (with the last events fetched) and says what went wrong.
    console.warn("Google Calendar:", error);
    return { events: hit?.events ?? [], error };
  }
}
