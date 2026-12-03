import type { CalendarItem } from "@/components/hr-calendar";

/** Colours, icons and the order of things on the HR calendar; shared by the /hr page and the dashboard widgets. */
export const TYPE_TONE: Record<CalendarItem["type"], string> = {
  holiday: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  religious: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  "us-holiday": "bg-blue-500/10 text-blue-800 dark:text-blue-300",
  blocked: "bg-red-500/15 text-red-800 dark:text-red-300",
  birthday: "bg-fuchsia-500/15 text-fuchsia-800 dark:text-fuchsia-300",
  anniversary: "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300",
  event: "bg-primary text-(--primary-fg)",
  google: "bg-teal-500/15 text-teal-800 dark:text-teal-300",
  "time-off": "bg-sky-500/15 text-sky-800 dark:text-sky-300",
};
export const TYPE_ICON: Record<CalendarItem["type"], string> = {
  holiday: "pi-star",
  religious: "pi-star",
  "us-holiday": "pi-flag",
  blocked: "pi-ban",
  birthday: "pi-gift",
  anniversary: "pi-trophy",
  event: "pi-calendar",
  google: "pi-google",
  "time-off": "pi-sun",
};
export const ORDER: CalendarItem["type"][] = ["holiday", "blocked", "event", "google", "religious", "us-holiday", "birthday", "anniversary", "time-off"];
