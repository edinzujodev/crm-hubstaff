import { and, asc, gte, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, weekday, ymd } from "@/lib/days";

/** Whose holiday it is: Bosnia and Herzegovina (ours), or the United States (shown so people know, never a day off). */
export type HolidayRegion = "ba" | "us";

export type HolidayEntry = {
  date: string;
  name: string;
  /** A day off for everyone: skipped when counting leave. Religious and US holidays are only shown. */
  dayOff: boolean;
  region: HolidayRegion;
  source: "built-in" | "custom";
  /** The holidays row, for custom ones. */
  id?: number;
};

/** Western (Gregorian) Easter Sunday. */
function westernEaster(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return ymd(y, Math.floor(n / 31), (n % 31) + 1);
}

/** Orthodox Easter Sunday: the Julian date, moved to the Gregorian calendar (13 days, right for 1900–2099). */
function orthodoxEaster(y: number) {
  const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
  const n = d + e + 114;
  return addDays(ymd(y, Math.floor(n / 31), (n % 31) + 1), 13);
}

/**
 * Ramazanski (1 Shawwal) and Kurban Bajram (10 Dhu al-Hijjah) follow the lunar calendar. The Umm al-Qura calendar
 * matches the days announced in BiH for 2024–2026; the Islamic Community still announces each year, so a super admin
 * can move a date on the Holidays tab (Change date) when it differs.
 */
const hijri = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { timeZone: "UTC", month: "numeric", day: "numeric" });

const bajramCache = new Map<number, { date: string; name: string }[]>();

/** The first days of Ramazanski and Kurban Bajram in a Gregorian year (worked out once per year). */
function bajramDays(year: number): { date: string; name: string }[] {
  const cached = bajramCache.get(year);
  if (cached) return cached;
  const out: { date: string; name: string }[] = [];
  for (let day = ymd(year, 1, 1); day.startsWith(`${year}-`); day = addDays(day, 1)) {
    const p = Object.fromEntries(hijri.formatToParts(new Date(`${day}T00:00:00Z`)).map((x) => [x.type, x.value]));
    if (p.month === "10" && p.day === "1") out.push({ date: day, name: "Ramazanski Bajram" });
    if (p.month === "12" && p.day === "10") out.push({ date: day, name: "Kurban Bajram" });
  }
  bajramCache.set(year, out);
  return out;
}

/** The nth weekday (0 Sunday … 6 Saturday) of a month; n = -1 for the last one. */
function nthWeekday(year: number, month: number, dow: number, n: number) {
  if (n > 0) {
    const first = ymd(year, month, 1);
    return addDays(first, ((dow - weekday(first) + 7) % 7) + 7 * (n - 1));
  }
  const last = addDays(ymd(year, month + 1, 1), -1);
  return addDays(last, -((weekday(last) - dow + 7) % 7));
}

/** US federal holidays (on their actual dates, not the observed weekday). Shown on the calendar, never a day off here. */
function usHolidays(year: number): Omit<HolidayEntry, "source">[] {
  const us = (date: string, name: string) => ({ date, name, dayOff: false, region: "us" as const });
  return [
    us(ymd(year, 1, 1), "New Year's Day"),
    us(nthWeekday(year, 1, 1, 3), "Martin Luther King Jr. Day"),
    us(nthWeekday(year, 2, 1, 3), "Presidents' Day"),
    us(nthWeekday(year, 5, 1, -1), "Memorial Day"),
    us(ymd(year, 6, 19), "Juneteenth"),
    us(ymd(year, 7, 4), "Independence Day"),
    us(nthWeekday(year, 9, 1, 1), "Labor Day"),
    us(nthWeekday(year, 10, 1, 2), "Columbus Day"),
    us(ymd(year, 11, 11), "Veterans Day"),
    us(nthWeekday(year, 11, 4, 4), "Thanksgiving"),
    us(ymd(year, 12, 25), "Christmas Day"),
  ];
}

/**
 * The built-in list: the public holidays of the Federation of BiH (days off for everyone), the main religious
 * holidays, shown on the calendar so people can book the ones they celebrate, and the US federal holidays.
 */
export function builtInHolidays(year: number): Omit<HolidayEntry, "source">[] {
  const off = (m: number, d: number, name: string) => ({ date: ymd(year, m, d), name, dayOff: true, region: "ba" as const });
  const rel = (date: string, name: string) => ({ date, name, dayOff: false, region: "ba" as const });
  const easter = westernEaster(year);
  const orthodox = orthodoxEaster(year);
  const list: Omit<HolidayEntry, "source">[] = [
    off(1, 1, "New Year's Day"),
    off(1, 2, "New Year's Day (second day)"),
    off(3, 1, "Independence Day"),
    off(5, 1, "Labour Day"),
    off(5, 2, "Labour Day (second day)"),
    off(11, 25, "Statehood Day"),
    rel(ymd(year, 1, 7), "Orthodox Christmas"),
    rel(addDays(orthodox, -2), "Orthodox Good Friday"),
    rel(addDays(orthodox, 1), "Orthodox Easter Monday"),
    rel(addDays(easter, 1), "Catholic Easter Monday"),
    rel(ymd(year, 11, 1), "All Saints' Day"),
    rel(ymd(year, 12, 25), "Catholic Christmas"),
  ];
  for (const b of bajramDays(year)) list.push(rel(b.date, b.name));
  list.push(...usHolidays(year));
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** How a hidden row matches the built-in holiday it hides (both lists have a New Year's Day and a Christmas). */
export const holidayKey = (h: { date: string; name: string; region: HolidayRegion }) => `${h.region}|${h.date}|${h.name}`;

/** Words that don't change what a holiday is: "US: New Year's Day" and "New Year's Day" are the same day. */
const FILLER = new Set(["day", "the", "and", "of", "catholic", "holiday", "holidays", "us", "observed", "public"]);
const meaning = (title: string) =>
  new Set(
    title
      .toLowerCase()
      .replace(/['’]s\b/g, "")
      .split(/[^a-z]+/)
      .filter((w) => w.length > 1 && !FILLER.has(w)),
  );
/** Two names for the same day (New Year's Day, Christmas…): they share a word that means something. */
export function sameMeaning(a: string, b: string) {
  const words = meaning(a);
  return [...meaning(b)].some((w) => words.has(w));
}

/** Every holiday from `from` to `to`: the built-in ones minus those a super admin hid, plus the custom ones. */
export async function holidaysBetween(from: string, to: string): Promise<HolidayEntry[]> {
  const rows = await db
    .select()
    .from(schema.holidays)
    .where(and(gte(schema.holidays.date, from), lte(schema.holidays.date, to)));
  const hidden = new Set(rows.filter((r) => r.source === "hidden").map(holidayKey));
  const out: HolidayEntry[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const h of builtInHolidays(y)) {
      if (h.date >= from && h.date <= to && !hidden.has(holidayKey(h))) out.push({ ...h, source: "built-in" });
    }
  }
  for (const r of rows) {
    if (r.source === "custom") {
      // A US holiday is never a day off here.
      out.push({ date: r.date, name: r.name, dayOff: r.region === "ba" && r.dayOff, region: r.region, source: "custom", id: r.id });
    }
  }
  // A US holiday on the same day as one here, meaning the same (New Year's Day, Christmas), is left out: the one
  // here is enough.
  const local = out.filter((h) => h.region !== "us");
  const kept = out.filter((h) => h.region !== "us" || !local.some((l) => l.date === h.date && sameMeaning(l.name, h.name)));
  return kept.sort((a, b) => a.date.localeCompare(b.date));
}

/** The days off for everyone from `from` to `to`. */
export async function daysOffBetween(from: string, to: string): Promise<Set<string>> {
  return new Set((await holidaysBetween(from, to)).filter((h) => h.dayOff).map((h) => h.date));
}

/** The blocked periods that touch `from`..`to`, earliest first. */
export async function blockedBetween(from: string, to: string) {
  return db
    .select()
    .from(schema.blockedPeriods)
    .where(and(lte(schema.blockedPeriods.startDate, to), gte(schema.blockedPeriods.endDate, from)))
    .orderBy(asc(schema.blockedPeriods.startDate));
}
