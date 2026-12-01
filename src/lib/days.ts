/** Calendar days as "yyyy-mm-dd" strings. All math is done in UTC so a day is never shifted by the time zone. */

export const toUtc = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
};

export const fromUtc = (d: Date) => d.toISOString().slice(0, 10);

export const ymd = (y: number, m: number, d: number) => fromUtc(new Date(Date.UTC(y, m - 1, d)));

export function addDays(day: string, n: number) {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

/** 0 = Sunday … 6 = Saturday. */
export const weekday = (day: string) => toUtc(day).getUTCDay();

export const isWeekend = (day: string) => {
  const w = weekday(day);
  return w === 0 || w === 6;
};

/** Every day from `from` to `to`, both included. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && fromUtc(toUtc(v)) === v;

/** "2026-11" for a day. */
export const monthOf = (day: string) => day.slice(0, 7);

/** First and last day of a "yyyy-mm" month. */
export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { first: ymd(y!, m!, 1), last: ymd(y!, m! + 1, 0) };
}

export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  return ymd(y!, m! + n, 1).slice(0, 7);
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...opts });

/** Every date in the app is written dd/mm/yyyy: "2026-03-03" -> "03/03/2026". */
export const dmy = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
/** "03/03/2026" */
export const fmtLongDay = (day: string) => dmy(day);
/** "Tue 03/03/2026" */
export const fmtShortDay = (day: string) => `${fmt({ weekday: "short" }).format(toUtc(day))} ${dmy(day)}`;
/** "November 2026" */
export const fmtMonth = (month: string) => fmt({ month: "long", year: "numeric" }).format(toUtc(`${month}-01`));

/** "03/03/2026 – 07/03/2026", or one day. */
export function fmtRange(from: string, to: string) {
  return from === to ? dmy(from) : `${dmy(from)} – ${dmy(to)}`;
}

/** A day with a two-digit year: "18/11/26". */
const dmyShort = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(2, 4)}`;
/** "18/11/26 – 20/11/26", or one day: "18/11/26". */
export function fmtShortRange(from: string, to: string) {
  return from === to ? dmyShort(from) : `${dmyShort(from)} – ${dmyShort(to)}`;
}

/** A due day from today: "Today", "Tomorrow", "In 3 days", "1 day overdue", "4 days overdue". */
export function dueIn(day: string, today: string) {
  const n = Math.round((toUtc(day).getTime() - toUtc(today).getTime()) / 86_400_000);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n > 1) return `In ${n} days`;
  return `${-n} ${n === -1 ? "day" : "days"} overdue`;
}

/** "1 day", "2.5 days" */
export const fmtDays = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${n === 1 ? "day" : "days"}`;
