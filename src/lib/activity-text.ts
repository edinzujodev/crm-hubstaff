import { dmy } from "@/lib/days";

/**
 * How HR → Activity reads a row: "<actor> <verb> <thing>", plus a line per changed field. Kept apart from
 * lib/activity.ts (which writes rows) so the wording can change without touching any action.
 */

/** The verb for each action, with {x} where the thing's name goes. */
export const VERBS: Record<string, string> = {
  "auth.sign_in": "signed in",
  "auth.sign_out": "signed out",
  "auth.too_many_codes": "was signed out after too many wrong two-step codes",
  "auth.blocked": "tried to sign in while blocked",
  "auth.not_approved": "Someone tried to sign in with {x}, which isn't on the approved list",
  "user.add": "added {x}",
  "user.update": "changed {x}",
  "user.block": "blocked {x}",
  "user.unblock": "unblocked {x}",
  "user.sign_out_everywhere": "signed {x} out everywhere",
  "user.reset_two_step": "reset two-step verification for {x}",
  "allowance.update": "changed the vacation days of {x}",
  "team.create": "created the team {x}",
  "team.update": "changed the team {x}",
  "team.delete": "deleted the team {x}",
  "task.create": "created the task {x}",
  "task.update": "changed the task {x}",
  "task.update_series": "changed the recurring task {x}",
  "task.delete": "deleted the task {x}",
  "task.restore": "restored the task {x}",
  "task.purge": "deleted the task {x} for good",
  "task.stop_repeating": "stopped the task {x} repeating",
  "task.delete_series": "deleted the recurring task {x}",
  "time.move": "moved tracked time to {x}",
  "client.create": "added the client {x}",
  "client.update": "changed the client {x}",
  "client.delete": "deleted the client {x}",
  "company.create": "added the company {x}",
  "company.update": "changed the company {x}",
  "company.delete": "deleted the company {x}",
  "project.create": "added the project {x}",
  "project.update": "changed the project {x}",
  "project.delete": "deleted the project {x}",
  "lead.create": "added the lead {x}",
  "lead.update": "changed the lead {x}",
  "lead.convert": "turned the lead {x} into a client",
  "lead.delete": "deleted the lead {x}",
  "settings.urgency": "changed the urgency levels",
  "settings.google_calendar_connect": "connected the Google Calendar of {x}",
  "settings.google_calendar_disconnect": "disconnected the Google Calendar of {x}",
};

/** The filter on HR → Activity: which actions each area covers. */
export const AREAS = [
  { key: "access", label: "Sign-in & access", prefixes: ["auth.", "user.block", "user.unblock", "user.sign_out", "user.reset"] },
  { key: "people", label: "People & teams", prefixes: ["user.add", "user.update", "allowance.", "team."] },
  { key: "tasks", label: "Tasks & time", prefixes: ["task.", "time."] },
  { key: "clients", label: "Clients & leads", prefixes: ["client.", "company.", "project.", "lead."] },
  { key: "settings", label: "Settings", prefixes: ["settings."] },
] as const;

export type AreaKey = (typeof AREAS)[number]["key"];

/** The period filter; 30 days when none is picked. "all" is everything kept (two years). */
export const RANGES = [
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "all", label: "Last 2 years" },
] as const;

export type ActivityFilter = { who: string; area: string; range: string; q: string };

/** Where clicking the thing goes, when it still exists. */
export function hrefFor(type: string, id: number | null, action: string): string | null {
  if (id === null || action.endsWith(".delete") || action === "task.purge") return null;
  switch (type) {
    case "user":
      return `/hr/people/${id}`;
    case "team":
      return `/hr/teams/${id}`;
    case "task":
      return `/tasks/${id}`;
    case "client":
      return `/clients/${id}`;
    case "lead":
      return `/leads/${id}`;
    default:
      return null;
  }
}

/** What each field is called, and what kind of value it holds (to show names instead of ids, dates as dd/mm/yyyy). */
export const FIELDS: Record<string, { label: string; kind?: "user" | "users" | "team" | "client" | "project" | "task" | "day" | "minutes" | "role" }> = {
  title: { label: "Title" },
  name: { label: "Name" },
  email: { label: "Email" },
  role: { label: "Role", kind: "role" },
  teamId: { label: "Team", kind: "team" },
  hubstaffUserId: { label: "Hubstaff id" },
  jobTitle: { label: "Job title" },
  startedOn: { label: "Start date", kind: "day" },
  annualLeaveDays: { label: "Vacation days a year" },
  days: { label: "Vacation days this year" },
  carriedOver: { label: "Carried over" },
  carryOverUntil: { label: "Carried over until", kind: "day" },
  phone: { label: "Phone" },
  birthDate: { label: "Birthday" },
  address: { label: "Address" },
  notes: { label: "Notes" },
  assigneeId: { label: "Assignee", kind: "user" },
  ownerId: { label: "Owner", kind: "user" },
  userId: { label: "Whose time", kind: "user" },
  leaderId: { label: "Team lead", kind: "user" },
  parentTeamId: { label: "Lead's team lead (team)", kind: "team" },
  joined: { label: "Joined", kind: "users" },
  left: { label: "Left", kind: "users" },
  maxOff: { label: "Off at once" },
  clientId: { label: "Client", kind: "client" },
  projectId: { label: "Project", kind: "project" },
  taskId: { label: "Task", kind: "task" },
  minutes: { label: "Time", kind: "minutes" },
  dueDate: { label: "Due date", kind: "day" },
  repeat: { label: "Repeats" },
  repeatShow: { label: "Shows up" },
  repeatLeadDays: { label: "Days before due" },
  kind: { label: "Kind" },
  contactName: { label: "Contact" },
  source: { label: "Source" },
  status: { label: "Status" },
  lostReason: { label: "Lost because" },
  expectedMonthlyValue: { label: "Expected monthly value" },
  approachingHours: { label: "Approaching (hours)" },
  criticalHours: { label: "Critical (hours)" },
};

export type Names = { user: Map<number, string>; team: Map<number, string>; client: Map<number, string>; project: Map<number, string>; task: Map<number, string> };

/** One value as text: names for ids, dd/mm/yyyy for days, "—" for nothing. */
export function showValue(kind: (typeof FIELDS)[string]["kind"], v: unknown, names: Names): string {
  if (v === null || v === undefined || v === "") return "—";
  switch (kind) {
    case "user":
    case "team":
    case "client":
    case "project":
    case "task":
      return names[kind].get(Number(v)) ?? `#${v}`;
    case "users":
      return (v as number[]).map((id) => names.user.get(id) ?? `#${id}`).join(", ");
    case "day":
      return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? dmy(v.slice(0, 10)) : String(v);
    case "minutes": {
      const m = Number(v);
      return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
    }
    case "role":
      return v === "super_admin" ? "Super admin" : "Staff";
    default:
      return String(v).replaceAll("_", " ");
  }
}
