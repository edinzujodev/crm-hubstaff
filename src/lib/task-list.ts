import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { assignableUsers, canManageTask, taskScope, type Auth } from "@/lib/auth";
import { canReviewTask } from "@/lib/review";
import { config } from "@/lib/config";
import { addDays, dueIn } from "@/lib/days";
import { fmtDateTime, fmtDay, fmtSpan, localDay, spanSince } from "@/lib/format";
import { KIND_LABEL } from "@/lib/project-kind";
import { nextHidden, periodLabel, taskName, upcomingCopies } from "@/lib/recurring";
import { TASK_SCOPES, type TaskScope } from "@/lib/task-scope";
import { listTemplates } from "@/lib/templates";
import { getLevels } from "@/lib/urgency-settings";
import { isSessionStale } from "@/lib/report";
import { urgencyOf } from "@/lib/urgency";

import { TASK_VIEWS, type DueGroup, type TaskView } from "@/lib/task-views";

export type { DueGroup, TaskView };

export type TaskStatus = "todo" | "in_progress" | "review" | "done";

/** One task as the client list needs it: plain values only, already worded. */
export type TaskItem = {
  id: number;
  /** How the task is named in popups and toasts (client and period included). */
  label: string;
  /** The line shown in the list: the period for a repeating task, else the title. */
  heading: string;
  /** The task's own title, shown under the period of a repeating task. */
  title: string;
  status: TaskStatus;
  repeat: "weekly" | "monthly" | null;
  seriesId: number | null;
  clientId: number | null;
  clientName: string | null;
  projectName: string | null;
  projectKind: string | null;
  assigneeId: number | null;
  assigneeName: string | null;
  dueDate: string | null;
  /** "in 3 days", "2 days late"… (empty when there is no due date). */
  dueText: string;
  dueDay: string | null;
  urgency: "critical" | "approaching" | null;
  group: DueGroup;
  createdDay: string;
  /** A repeat copy that only shows in To do from this day (dd/mm/yyyy), while that day is still ahead. */
  startsOn: string | null;
  completedAt: string | null;
  completedSort: string;
  blocked: { reason: string | null; since: string | null; at: string | null; total: string | null } | null;
  returned: { note: string | null; at: string | null } | null;
  approvedAt: string | null;
  deleted: boolean;
  canManage: boolean;
  canReview: boolean;
  /** Who the task is assigned to, when that isn't you: only they can start it. */
  lockedTo: string | null;
  /** Who has it, when it's someone else's but you manage it: starting it takes it over. */
  takeOverFrom: string | null;
  /** Your running session on this task. */
  runningSince: string | null;
  othersWorking: number;
  description: string | null;
  checklist: { id: number; text: string; done: boolean }[];
  nextPeriod: { id: number; label: string } | null;
  /** The fields the ⋯ menu edits. */
  menu: {
    id: number;
    title: string;
    label: string;
    clientId: number | null;
    projectId: number | null;
    assigneeId: number | null;
    dueDate: string | null;
    repeat: "weekly" | "monthly" | null;
    repeatLeadDays: number | null;
    repeatShow: (typeof schema.tasks.$inferSelect)["repeatShow"];
    seriesId: number | null;
    blocked: boolean;
  };
};

/** A task row as the lists load it: the task and the names around it. */
export type TaskSourceRow = {
  task: typeof schema.tasks.$inferSelect;
  clientName: string | null;
  assigneeName: string | null;
  projectName: string | null;
  projectKind: "one_off" | "ongoing" | null;
};

/** What turning rows into TaskItems needs, loaded once for the whole list. */
export type ItemContext = {
  auth: Auth;
  now: Date;
  today: string;
  levels: Awaited<ReturnType<typeof getLevels>>;
  upcoming: Awaited<ReturnType<typeof upcomingCopies>>;
  checklists: Map<number, TaskItem["checklist"]>;
  blockedTotals: Map<number, { ms: number; times: number }>;
  openSessions: { taskId: number; userId: number; startedAt: Date }[];
};

/** One task, worded for the list and the side panel (shared by /tasks and /tasks2). */
export function toTaskItem(
  { task, clientName, assigneeName, projectName, projectKind }: TaskSourceRow,
  { auth, now, today, levels, upcoming, checklists, blockedTotals, openSessions }: ItemContext,
): TaskItem {
  const me = auth.user;
  const weekEnd = addDays(today, 7);
  const mine = openSessions.find((s) => s.userId === me.id) ?? null;
  const label = taskName(task, clientName);
  const isBlocked = !!task.blockedAt && task.status !== "done" && !task.deletedAt;
  const isReturned =
    (task.status === "todo" || task.status === "in_progress") && task.reviewResult === "rejected" && !task.deletedAt;
  const urgency = task.deletedAt || task.status === "done" ? null : urgencyOf(task, levels, config.timeZone, now);
  const manage = canManageTask(auth, task);
  const next =
    manage && task.repeat && !task.deletedAt ? nextHidden(upcoming.get(task.seriesId ?? -1), task.dueDate) : null;
  const totals = blockedTotals.get(task.id);
  const group: DueGroup = !task.dueDate
    ? "none"
    : task.dueDate < today
      ? "overdue"
      : task.dueDate === today
        ? "today"
        : task.dueDate <= weekEnd
          ? "week"
          : "later";
  return {
    id: task.id,
    label,
    heading: task.repeat && task.dueDate ? periodLabel(task.repeat, task.dueDate) : task.title,
    title: task.title,
    status: task.status,
    repeat: task.repeat,
    seriesId: task.seriesId,
    clientId: task.clientId,
    clientName,
    projectName,
    projectKind: projectName ? KIND_LABEL[projectKind ?? "one_off"] : null,
    assigneeId: task.assigneeId,
    assigneeName,
    dueDate: task.dueDate,
    dueText: task.dueDate && task.status !== "done" && !task.deletedAt ? dueIn(task.dueDate, today) : "",
    dueDay: task.dueDate ? fmtDay(task.dueDate) : null,
    urgency: urgency === "critical" || urgency === "approaching" ? urgency : null,
    group,
    createdDay: fmtDay(localDay(task.createdAt, config.timeZone)),
    startsOn: task.startDate && task.startDate > today && task.status !== "done" ? fmtDay(task.startDate) : null,
    completedAt: task.doneAt ? fmtDateTime(task.doneAt, config.timeZone) : null,
    completedSort: task.doneAt?.toISOString() ?? "",
    blocked: isBlocked
      ? {
          reason: task.blockedReason,
          since: task.blockedAt ? spanSince(task.blockedAt) : null,
          at: task.blockedAt ? fmtDateTime(task.blockedAt, config.timeZone) : null,
          total:
            totals && totals.times > 1 ? `${fmtSpan(totals.ms)} blocked in total, over ${totals.times} times` : null,
        }
      : null,
    returned: isReturned
      ? { note: task.reviewNote, at: task.reviewedAt ? fmtDateTime(task.reviewedAt, config.timeZone) : null }
      : null,
    approvedAt:
      task.status === "done" && task.reviewResult === "approved"
        ? task.reviewedAt
          ? fmtDateTime(task.reviewedAt, config.timeZone)
          : ""
        : null,
    deleted: !!task.deletedAt,
    canManage: manage,
    canReview: canReviewTask(auth, task),
    lockedTo: task.assigneeId && task.assigneeId !== me.id && !manage ? (assigneeName ?? "someone else") : null,
    takeOverFrom: task.assigneeId && task.assigneeId !== me.id && manage ? (assigneeName ?? "someone else") : null,
    runningSince: mine?.taskId === task.id ? mine.startedAt.toISOString() : null,
    othersWorking: openSessions.filter((s) => s.taskId === task.id && s.userId !== me.id).length,
    description: task.description,
    checklist: checklists.get(task.id) ?? [],
    nextPeriod: next && task.repeat ? { id: next.id, label: periodLabel(task.repeat, next.dueDate) } : null,
    menu: {
      id: task.id,
      title: task.title,
      label,
      clientId: task.clientId,
      projectId: task.projectId,
      assigneeId: task.assigneeId,
      dueDate: task.dueDate,
      repeat: task.repeat,
      repeatLeadDays: task.repeatLeadDays,
      repeatShow: task.repeatShow,
      seriesId: task.seriesId,
      blocked: isBlocked,
    },
  };
}

export type TaskListParams = { view?: string; scope?: string; team?: string; person?: string; savedScope?: string };

/** Everything /tasks2 shows, for the signed-in person. Same rules as /tasks: who sees which task, who may do what. */
export async function loadTaskList(auth: Auth, params: TaskListParams) {
  const me = auth.user;
  const isWorker = auth.role === "worker";
  const [rows, clients, users, openSessions, projects, templates, levels] = await Promise.all([
    db
      .select({
        task: schema.tasks,
        clientName: schema.clients.name,
        assigneeName: schema.users.name,
        projectName: schema.projects.name,
        projectKind: schema.projects.kind,
      })
      .from(schema.tasks)
      .leftJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
      .leftJoin(schema.clients, eq(schema.tasks.clientId, schema.clients.id))
      .leftJoin(schema.users, eq(schema.tasks.assigneeId, schema.users.id))
      .where(taskScope(auth))
      .orderBy(desc(schema.tasks.id)),
    db.select({ id: schema.clients.id, name: schema.clients.name }).from(schema.clients).orderBy(schema.clients.name),
    assignableUsers(auth),
    db.select().from(schema.workSessions).where(isNull(schema.workSessions.endedAt)),
    db
      .select({
        id: schema.projects.id,
        name: schema.projects.name,
        clientId: schema.projects.clientId,
        kind: schema.projects.kind,
      })
      .from(schema.projects)
      .orderBy(asc(schema.projects.name)),
    isWorker ? Promise.resolve([]) : listTemplates(),
    getLevels(),
  ]);

  const now = new Date();
  const today = localDay(now, config.timeZone);

  // Whose tasks: workers only their own. Others pick mine / team / unassigned (remembered), or a team and a person.
  const wanted = params.scope ?? params.savedScope;
  const scope: TaskScope = !isWorker && TASK_SCOPES.find((s) => s === wanted) ? (wanted as TaskScope) : "mine";
  const [allTeams, allPeople] = isWorker
    ? [[], []]
    : await Promise.all([
        db.select({ id: schema.teams.id, name: schema.teams.name }).from(schema.teams).orderBy(schema.teams.name),
        db
          .select({ id: schema.users.id, name: schema.users.name, teamId: schema.users.teamId })
          .from(schema.users)
          .orderBy(schema.users.name),
      ]);
  const teamOptions = allTeams.filter((t) => auth.role === "super_admin" || auth.ledTeamIds.includes(t.id));
  const teamIds = new Set(teamOptions.map((t) => t.id));
  const team = teamIds.has(Number(params.team)) ? Number(params.team) : null;
  const peopleOptions = allPeople.filter((u) =>
    team !== null ? u.teamId === team : auth.role === "super_admin" || (u.teamId !== null && teamIds.has(u.teamId)),
  );
  const person = peopleOptions.some((u) => u.id === Number(params.person)) ? Number(params.person) : null;

  const inScope = rows.filter(({ task }) =>
    person !== null
      ? task.assigneeId === person
      : team !== null
        ? task.teamId === team
        : scope === "team" || canReviewTask(auth, task)
          ? true
          : scope === "unassigned"
            ? !task.assigneeId
            : task.assigneeId === me.id,
  );

  const matches: Record<TaskView, (t: (typeof rows)[number]["task"]) => boolean> = {
    // A repeat copy waiting for its start date stays out until then.
    todo: (t) => !t.deletedAt && (t.status === "todo" || t.status === "in_progress") && !(t.startDate && t.startDate > today),
    review: (t) => !t.deletedAt && t.status === "review",
    done: (t) => !t.deletedAt && t.status === "done",
    trash: (t) => t.deletedAt !== null,
    recurring: () => false,
  };
  // Trash and the recurring series are for people who manage tasks.
  const views = TASK_VIEWS.filter((v) => !(isWorker && (v === "trash" || v === "recurring")));
  const view: TaskView = views.find((v) => v === params.view) ?? "todo";
  const counts = Object.fromEntries(views.map((v) => [v, inScope.filter((r) => matches[v](r.task)).length])) as Record<
    TaskView,
    number
  >;
  const visible = inScope.filter((r) => matches[view](r.task));
  const ids = visible.map((v) => v.task.id);

  const [checklistRows, blockRows, upcoming] = await Promise.all([
    ids.length
      ? db
          .select()
          .from(schema.taskChecklistItems)
          .where(inArray(schema.taskChecklistItems.taskId, ids))
          .orderBy(asc(schema.taskChecklistItems.position), asc(schema.taskChecklistItems.id))
      : Promise.resolve([]),
    ids.length ? db.select().from(schema.taskBlocks).where(inArray(schema.taskBlocks.taskId, ids)) : Promise.resolve([]),
    upcomingCopies([...new Set(visible.map((v) => v.task.seriesId).filter((id): id is number => id !== null))], today),
  ]);
  const checklists = new Map<number, TaskItem["checklist"]>();
  for (const r of checklistRows) {
    const list = checklists.get(r.taskId) ?? [];
    list.push({ id: r.id, text: r.text, done: r.doneAt !== null });
    checklists.set(r.taskId, list);
  }
  const blockedTotals = new Map<number, { ms: number; times: number }>();
  for (const b of blockRows) {
    const cur = blockedTotals.get(b.taskId) ?? { ms: 0, times: 0 };
    cur.ms += Math.max(0, (b.unblockedAt ?? now).getTime() - b.blockedAt.getTime());
    cur.times += 1;
    blockedTotals.set(b.taskId, cur);
  }
  const mine = openSessions.find((s) => s.userId === me.id) ?? null;

  const ctx: ItemContext = { auth, now, today, levels, upcoming, checklists, blockedTotals, openSessions };
  const items = visible.map((r) => toTaskItem(r, ctx));

  // To do and Review: soonest due first (no date last). Done: latest first. Trash: newest first.
  const byDue = (a: TaskItem, b: TaskItem) => (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") || b.id - a.id;
  if (view === "done") items.sort((a, b) => b.completedSort.localeCompare(a.completedSort));
  else if (view !== "trash") items.sort(byDue);

  // The task your timer runs on, wherever it is listed.
  const running = mine
    ? (() => {
        const r = rows.find((x) => x.task.id === mine.taskId);
        return r
          ? {
              id: r.task.id,
              label: taskName(r.task, r.clientName),
              since: mine.startedAt.toISOString(),
              // Open for very long: probably forgotten.
              stale: isSessionStale(mine.startedAt),
            }
          : null;
      })()
    : null;

  return {
    view,
    views,
    counts,
    items,
    scope,
    team,
    person,
    running,
    isWorker,
    teamLabel: auth.role === "super_admin" ? "Everyone's tasks" : "Team tasks",
    teamOptions: teamOptions.length > 1 ? teamOptions.map((t) => ({ id: t.id, label: t.name })) : [],
    peopleOptions: peopleOptions.map((u) => ({ id: u.id, name: u.name })),
    clients,
    users,
    projects,
    templates,
  };
}

export type TaskListData = Awaited<ReturnType<typeof loadTaskList>>;
