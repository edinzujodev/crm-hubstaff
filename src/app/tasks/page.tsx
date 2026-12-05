import { ListSkeleton } from "@/components/page-skeleton";
import { dueIn } from "@/lib/days";
import Link from "next/link";
import { cookies } from "next/headers";
import { TaskScopeToggle } from "@/components/task-scope-toggle";
import { ApprovedBadge, BlockedBadge, OnReviewBadge, ReturnedBadge } from "@/components/approved-badge";
import { TaskPeopleFilter } from "@/components/task-people-filter";
import { SERIES_STATES, type SeriesState } from "@/lib/series-state";
import {
  TASK_SCOPE_COOKIE,
  TASK_SCOPES,
  type TaskScope,
} from "@/lib/task-scope";
import { Fragment, Suspense } from "react";
import { asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { ReopenTaskButton } from "@/components/reopen-task-button";
import { PurgeTaskButton } from "@/components/purge-task-button";
import { RestoreTaskButton } from "@/components/restore-task-button";
import { NewTaskForm } from "@/components/new-task-form";
import { TaskMenu } from "@/components/task-menu";
import { DataGrid } from "@/components/data-grid";
import { SeriesTable } from "@/components/series-table";
import { TabCard } from "@/components/tab-card";
import { TimerControls } from "@/components/timer-controls";
import { config } from "@/lib/config";
import { assignableUsers, canManageTask, pageGuard, taskScope } from "@/lib/auth";
import { canReviewTask } from "@/lib/review";
import { ReviewActions } from "@/components/review-actions";
import { saveHiddenTaskColumns } from "./columns-action";
import { TaskPanel } from "@/components/tasks2/task-drawer";
import { toTaskItem, type ItemContext } from "@/lib/task-list";
import {
  fmtDateTime,
  fmtDay,
  localDay,
  truncate,
} from "@/lib/format";
import { isSessionStale } from "@/lib/report";
import { KIND_LABEL } from "@/lib/project-kind";
import { listSeries } from "@/lib/series";
import { listTemplates } from "@/lib/templates";
import { periodLabel, taskName, upcomingCopies } from "@/lib/recurring";
import { Avatar } from "@/components/avatar";
import { getLevels } from "@/lib/urgency-settings";
import { hoursUntilDue, timeLeftLabel, urgencyOf } from "@/lib/urgency";

const TITLE_MAX = 50;

type TaskStatus = "todo" | "in_progress" | "review" | "done";
const STATUS: Record<TaskStatus, [string, string]> = {
  todo: ["Open", "bg-zinc-400"],
  in_progress: ["In progress", "bg-sky-500"],
  review: ["On review", "bg-violet-500"],
  done: ["Completed", "bg-emerald-500"],
};
/** Sorting the Status column: from not started to completed. */
const STATUS_ORDER: Record<TaskStatus, string> = { todo: "1", in_progress: "2", review: "3", done: "4" };

/** Where the task is: a coloured dot and its name. */
function StatusLabel({ status }: { status: TaskStatus }) {
  const [label, dot] = STATUS[status];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden />
      {label}
    </span>
  );
}

/** How often a task repeats, in a word. */
const repeatWord = (repeat: "weekly" | "monthly" | null) =>
  repeat === "weekly" ? "Weekly" : repeat === "monthly" ? "Monthly" : "One-time";

/** W weekly, M monthly, O one-time: a small grey letter, with the full word on hover. */
function TypeChip({ repeat }: { repeat: "weekly" | "monthly" | null }) {
  const word = repeatWord(repeat);
  const letter = word[0];
  return (
    <span
      title={word}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-black/5 text-xs font-semibold text-muted dark:bg-white/10"
    >
      {letter}
      <span className="sr-only"> {word}</span>
    </span>
  );
}

async function TaskList({
  filter,
}: {
  filter: Promise<{ show?: string; scope?: string; state?: string; team?: string; person?: string }>;
}) {
  const [auth, { show, scope: scopeParam, state: stateParam, team: teamParam, person: personParam }] = await Promise.all([
    pageGuard(),
    filter,
  ]);
  const me = auth.user;
  const [tasks, clients, users, openSessions, projects, series, templates] =
    await Promise.all([
      db
        .select({
          task: schema.tasks,
          clientName: schema.clients.name,
          assigneeName: schema.users.name,
          projectName: schema.projects.name,
          projectKind: schema.projects.kind,
        })
        .from(schema.tasks)
        .leftJoin(
          schema.projects,
          eq(schema.tasks.projectId, schema.projects.id),
        )
        .leftJoin(schema.clients, eq(schema.tasks.clientId, schema.clients.id))
        .leftJoin(schema.users, eq(schema.tasks.assigneeId, schema.users.id))
        .where(taskScope(auth))
        // Newest first, and nothing else: starting or taking over a task changes its status and owner, not its place.
        .orderBy(desc(schema.tasks.id)),
      db
        .select({ id: schema.clients.id, name: schema.clients.name })
        .from(schema.clients)
        .orderBy(schema.clients.name),
      assignableUsers(auth),
      db
        .select()
        .from(schema.workSessions)
        .where(isNull(schema.workSessions.endedAt)),
      db
        .select({
          id: schema.projects.id,
          name: schema.projects.name,
          clientId: schema.projects.clientId,
          kind: schema.projects.kind,
        })
        .from(schema.projects)
        .orderBy(asc(schema.projects.name)),
      // Critical and Recurring are for people who manage tasks, not workers.
      auth.role === "worker" ? Promise.resolve([]) : listSeries(auth),
      auth.role === "worker" ? Promise.resolve([]) : listTemplates(),
    ]);
  const levels = await getLevels();
  const isWorker = auth.role === "worker";

  const today = localDay(new Date(), config.timeZone);
  const mine = openSessions.find((s) => s.userId === me?.id);
  const mineTask = mine
    ? tasks.find((t) => t.task.id === mine.taskId)?.task
    : undefined;
  // Workers only ever see their own tasks. Everyone else picks mine / team, and the pick is remembered.
  const saved = (await cookies()).get(TASK_SCOPE_COOKIE)?.value;
  const wanted = scopeParam ?? saved;
  const scope: TaskScope =
    !isWorker && TASK_SCOPES.find((s) => s === wanted)
      ? (wanted as TaskScope)
      : "mine";
  // Pick a team (for someone who leads team leaders) and a person from it. Workers have no such filter.
  const [allTeams, allPeople] = isWorker
    ? [[], []]
    : await Promise.all([
        db.select({ id: schema.teams.id, name: schema.teams.name, leaderId: schema.teams.leaderId }).from(schema.teams).orderBy(schema.teams.name),
        db.select({ id: schema.users.id, name: schema.users.name, teamId: schema.users.teamId }).from(schema.users).orderBy(schema.users.name),
      ]);
  const teamOptions = allTeams.filter((t) => auth.role === "super_admin" || auth.ledTeamIds.includes(t.id));
  const teamIds = new Set(teamOptions.map((t) => t.id));
  const teamSel = teamIds.has(Number(teamParam)) ? Number(teamParam) : null;
  const peopleOptions = allPeople.filter((u) =>
    teamSel !== null ? u.teamId === teamSel : auth.role === "super_admin" || (u.teamId !== null && teamIds.has(u.teamId)),
  );
  const personSel = peopleOptions.some((u) => u.id === Number(personParam)) ? Number(personParam) : null;
  const filterQuery = `${teamSel !== null ? `&team=${teamSel}` : ""}${personSel !== null ? `&person=${personSel}` : ""}`;
  // Tasks waiting for your review always show, whichever list you picked. A picked person or team replaces
  // the My / Team / Unassigned choice.
  const inScope = tasks.filter(({ task }) =>
    personSel !== null
      ? task.assigneeId === personSel
      : teamSel !== null
        ? task.teamId === teamSel
        : scope === "team" || canReviewTask(auth, task)
          ? true
          : scope === "unassigned"
            ? !task.assigneeId
            : !me || task.assigneeId === me.id,
  );
  const now = new Date();
  type Row = (typeof tasks)[number];
  // Critical: open tasks that are overdue or due within the critical hours. A repeat copy that
  // has not reached its start date is not active yet.
  const urgent = ({ task }: Row) => {
    if (!task.dueDate || (task.startDate && task.startDate > today))
      return false;
    const level = urgencyOf(task, levels, config.timeZone, now);
    return level === "critical";
  };
  const tabs = [
    "open",
    "review",
    "completed",
    "critical",
    "recurring",
    "blocked",
    "deleted",
  ] as const;
  type Tab = (typeof tabs)[number];
  const managerOnly: Tab[] = ["critical", "recurring", "deleted"];
  const asked = tabs.find((t) => t === show);
  const tab: Tab =
    asked && !(isWorker && managerOnly.includes(asked)) ? asked : "open";
  const matches = {
    // A repeat copy waiting for its start date stays out of the open lists until then.
    // Not started and started are open: the Status column tells them apart. Waiting for review has its own tab.
    open: ({ task }: Row) =>
      !task.deletedAt &&
      task.status !== "done" &&
      task.status !== "review" &&
      !(task.startDate && task.startDate > today),
    review: ({ task }: Row) => !task.deletedAt && task.status === "review",
    blocked: ({ task }: Row) => !task.deletedAt && task.status !== "done" && !!task.blockedAt,
    critical: (row: Row) =>
      !row.task.deletedAt &&
      row.task.status !== "done" &&
      row.task.status !== "review" &&
      urgent(row),
    completed: ({ task }: Row) => !task.deletedAt && task.status === "done",
    deleted: ({ task }: Row) => task.deletedAt !== null,
  };
  const counts: Record<Tab, number> = {
    open: inScope.filter(matches.open).length,
    review: inScope.filter(matches.review).length,
    blocked: inScope.filter(matches.blocked).length,
    critical: inScope.filter(matches.critical).length,
    recurring: series.filter((s) => s.repeat).length,
    completed: inScope.filter(matches.completed).length,
    deleted: inScope.filter(matches.deleted).length,
  };
  const taskTabs = (
    [
      ["open", "Open"],
      ["review", "On review"],
      ["completed", "Completed"],
      ["critical", "Critical"],
      ["recurring", "Recurring"],
      ["blocked", "Blocked"],
      ["deleted", "Deleted"],
    ] as const
  ).filter(([key]) => !isWorker || !managerOnly.includes(key));
  // Recurring: tasks that still repeat are what people work with, so they are the default.
  const seriesState: SeriesState = SERIES_STATES.find((s) => s === stateParam) ?? "active";
  const shownSeries = series.filter((s) =>
    seriesState === "all" ? true : seriesState === "stopped" ? !s.repeat : !!s.repeat,
  );
  // The Review column is in every task list, so approved tasks look the same wherever they show.
  const showReview = true;
  const hoursLeft = (r: Row) =>
    hoursUntilDue(r.task.dueDate!, config.timeZone, now);
  const visible =
    tab === "recurring"
      ? []
      : inScope
          .filter(matches[tab])
          .sort((a, b) =>
            tab === "critical" ? hoursLeft(a) - hoursLeft(b) : 0,
          );

  const upcoming = await upcomingCopies(
    [
      ...new Set(
        visible
          .map((v) => v.task.seriesId)
          .filter((id): id is number => id !== null),
      ),
    ],
    today,
  );
  const checklists = new Map<
    number,
    { id: number; text: string; done: boolean }[]
  >();
  if (visible.length) {
    const rows = await db
      .select()
      .from(schema.taskChecklistItems)
      .where(
        inArray(
          schema.taskChecklistItems.taskId,
          visible.map((v) => v.task.id),
        ),
      )
      .orderBy(
        asc(schema.taskChecklistItems.position),
        asc(schema.taskChecklistItems.id),
      );
    for (const r of rows) {
      const list = checklists.get(r.taskId) ?? [];
      list.push({ id: r.id, text: r.text, done: r.doneAt !== null });
      checklists.set(r.taskId, list);
    }
  }

  // How long each visible task has been blocked in all: every block, and the one still going until now.
  const blockedTotals = new Map<number, { ms: number; times: number }>();
  if (visible.length) {
    const blocks = await db
      .select()
      .from(schema.taskBlocks)
      .where(inArray(schema.taskBlocks.taskId, visible.map((v) => v.task.id)));
    for (const b of blocks) {
      const cur = blockedTotals.get(b.taskId) ?? { ms: 0, times: 0 };
      cur.ms += Math.max(0, (b.unblockedAt ?? now).getTime() - b.blockedAt.getTime());
      cur.times += 1;
      blockedTotals.set(b.taskId, cur);
    }
  }
  // What the side panel needs to show a task (the same panel as /tasks2).
  const panelCtx: ItemContext = { auth, now, today, levels, upcoming, checklists, blockedTotals, openSessions };
  const panelData = { clients, users, projects };
  const panelRunning =
    mine && mineTask
      ? {
          id: mineTask.id,
          label: taskName(mineTask, tasks.find((t) => t.task.id === mineTask.id)?.clientName),
          since: mine.startedAt.toISOString(),
          stale: isSessionStale(mine.startedAt),
        }
      : null;

  return (
    <div className="space-y-4">
      {mine && mineTask && (
        <div className="card flex flex-wrap items-center gap-3 border-emerald-500/50 p-3 text-sm">
          <span>
            You are working on{" "}
            <Link
              href={`/tasks/${mineTask.id}`}
              className="font-medium underline"
            >
              {mineTask.title}
            </Link>{" "}
            since {fmtDateTime(mine.startedAt, config.timeZone)}.
          </span>
          {isSessionStale(mine.startedAt) && (
            <span className="text-amber-700 dark:text-amber-400">
              Open for a long time. Forgot to Stop?
            </span>
          )}
        </div>
      )}

      <TabCard
        tabs={taskTabs.map(([key, label]) => ({
          label,
          href: `/tasks${key === "open" ? "" : `?show=${key}`}${
            filterQuery ? (key === "open" ? `?${filterQuery.slice(1)}` : filterQuery) : ""
          }`,
          count: counts[key],
          alarm: key === "critical" && counts.critical > 0,
          end: key === "critical" || key === "recurring" || key === "blocked" || key === "deleted",
        }))}
        active={Math.max(
          0,
          taskTabs.findIndex(([key]) => key === tab),
        )}
        actions={
          !isWorker ? (
            <NewTaskForm
              clients={clients}
              users={users}
              projects={projects}
              templates={templates}
            />
          ) : undefined
        }
      >
        {tab === "recurring" ? (
          <SeriesTable
            series={shownSeries}
            state={seriesState}
            edit={{
              clients,
              users,
              projects,
              taskOf: (id) => {
                const t = tasks.find((r) => r.task.id === id)?.task;
                return t
                  ? {
                      id: t.id,
                      title: t.title,
                      clientId: t.clientId,
                      projectId: t.projectId,
                      assigneeId: t.assigneeId,
                      dueDate: t.dueDate,
                      repeat: t.repeat,
                      repeatLeadDays: t.repeatLeadDays,
                      repeatShow: t.repeatShow,
                    }
                  : null;
              },
            }}
          />
        ) : (
          <DataGrid
            flush
            alwaysSearch
            toolbar={
              !isWorker ? (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <TaskPeopleFilter
                    teams={teamOptions.length > 1 ? teamOptions.map((t) => ({ id: t.id, label: t.name })) : []}
                    people={peopleOptions.map((u) => ({ id: u.id, name: u.name }))}
                    team={teamSel}
                    person={personSel}
                  />
                  <TaskScopeToggle
                    scope={scope}
                    teamLabel={
                      auth.role === "super_admin"
                        ? "Everyone's tasks"
                        : "Team tasks"
                    }
                  />
                </div>
              ) : undefined
            }
            empty="No tasks here."
            drawer
            columns={{ hidden: me.hiddenTaskColumns ?? [], save: saveHiddenTaskColumns }}
            headers={[
              { label: "Task", fixed: true },
              { label: "Type", filter: true },
              { label: "Status", filter: true },
              ...(showReview ? [{ label: "Review", filter: true }] : []),
              ...(isWorker ? [] : [{ label: "Assignee", filter: true }]),
              { label: "Client", filter: true },
              { label: "Project", filter: true },
              "Created",
              "Due",
              ...(tab === "completed" ? ["Completed on"] : []),
            ]}
            rows={visible.map(
              ({
                task,
                clientName,
                assigneeName,
                projectName,
                projectKind,
              }) => {
                const others = openSessions.filter(
                  (s) => s.taskId === task.id && s.userId !== me?.id,
                );
                const urgency = task.deletedAt
                  ? null
                  : urgencyOf(task, levels, config.timeZone);
                const manage = canManageTask(auth, task);
                const label = taskName(task, clientName);
                const isBlocked =
                  !!task.blockedAt && task.status !== "done" && !task.deletedAt;
                // Only the latest review, and only when it sent the task back.
                const isReturned =
                  (task.status === "todo" || task.status === "in_progress") &&
                  task.reviewResult === "rejected" &&
                  !task.deletedAt;
                const approved = task.status === "done" && task.reviewResult === "approved";
                const search = [
                  task.deletedAt
                    ? "deleted"
                    : task.status === "done"
                      ? "completed done finished"
                      : task.status === "review"
                        ? "on review review"
                        : task.status === "in_progress"
                          ? "in progress started"
                          : "open",
                  isBlocked ? `blocked ${task.blockedReason ?? ""}` : "",
                  approved ? "approved" : "",
                  isReturned ? `returned ${task.reviewNote ?? ""}` : "",
                  task.repeat === "weekly"
                    ? "weekly recurring repeating"
                    : task.repeat === "monthly"
                      ? "monthly recurring repeating"
                      : "one-time once",
                  assigneeName ?? "unassigned",
                  clientName ?? "",
                  projectName ? `${projectName} ${KIND_LABEL[projectKind ?? "one_off"]}` : "",
                  urgency === "critical" ? "critical overdue" : urgency === "approaching" ? "approaching soon" : "",
                  task.dueDate ?? "",
                  task.doneAt ? fmtDateTime(task.doneAt, config.timeZone) : "",
                ].join(" ");
                return {
                  key: task.id,
                  search,
                  tone: isBlocked
                    ? ("blocked" as const)
                    : urgency === "critical"
                      ? ("critical" as const)
                      : urgency === "approaching"
                        ? ("approaching" as const)
                        : undefined,
                  // What the column filters offer.
                  filter: [
                    undefined,
                    repeatWord(task.repeat),
                    STATUS[task.status][0],
                    ...(showReview
                      ? [
                          [
                            isBlocked ? "Blocked" : "",
                            task.status === "review" ? "On review" : "",
                            approved ? "Approved" : "",
                            isReturned ? "Returned" : "",
                          ].filter(Boolean),
                        ]
                      : []),
                    ...(isWorker ? [] : [assigneeName ?? "Unassigned"]),
                    clientName,
                    projectName,
                  ],
                  sort: [
                    task.title,
                    repeatWord(task.repeat),
                    STATUS_ORDER[task.status],
                    ...(showReview ? [task.reviewResult ?? ""] : []),
                    ...(isWorker ? [] : [assigneeName ?? ""]),
                    clientName ?? "",
                    projectName ?? "",
                    task.createdAt.toISOString(),
                    task.dueDate ?? "9999-12-31",
                    ...(tab === "completed" ? [task.doneAt?.toISOString() ?? ""] : []),
                  ],
                  cells: [
                    <div key="title" className="min-w-0">
                      <Link
                        href={`/tasks/${task.id}`}
                        className="font-medium hover:underline"
                        title={task.title}
                      >
                        {task.repeat && task.dueDate
                          ? periodLabel(task.repeat, task.dueDate)
                          : truncate(task.title, TITLE_MAX)}
                      </Link>
                      {task.startDate &&
                        task.startDate > today &&
                        task.status !== "done" && (
                          <span
                            className="badge ml-2 text-muted"
                            title="Shows in your open tasks from this day"
                          >
                            Starts {fmtDay(task.startDate)}
                          </span>
                        )}
                      {others.length > 0 && (
                        <span className="ml-2 text-xs text-emerald-700 dark:text-emerald-400">
                          ● {others.length} working now
                        </span>
                      )}
                      {task.repeat && task.dueDate && (
                        <p className="text-xs text-muted">
                          {truncate(task.title, TITLE_MAX)}
                        </p>
                      )}
                    </div>,
                    // W weekly, M monthly, O one-time.
                    <TypeChip key="type" repeat={task.repeat} />,
                    <StatusLabel key="status" status={task.status} />,
                    ...(showReview
                      ? [
                          isBlocked ||
                          task.status === "review" ||
                          (task.status === "done" && task.reviewResult === "approved") ||
                          isReturned ? (
                            <div key="review" className="flex items-center gap-1.5">
                              {isBlocked && <BlockedBadge reason={task.blockedReason} />}
                              {task.status === "done" && task.reviewResult === "approved" && (
                                <ApprovedBadge
                                  at={task.reviewedAt ? fmtDateTime(task.reviewedAt, config.timeZone) : undefined}
                                />
                              )}
                              {task.status === "review" && <OnReviewBadge />}
                              {isReturned && <ReturnedBadge reason={task.reviewNote} />}
                            </div>
                          ) : (
                            <span key="review" className="text-muted">
                              —
                            </span>
                          ),
                        ]
                      : []),
                    ...(isWorker
                      ? []
                      : [
                          assigneeName ? (
                            <span
                              key="assignee"
                              className="inline-flex"
                              title={assigneeName}
                            >
                              <Avatar name={assigneeName} userId={task.assigneeId} size="sm" />
                              <span className="sr-only">{assigneeName}</span>
                            </span>
                          ) : (
                            <span
                              key="assignee"
                              className="text-muted"
                              title="Unassigned"
                            >
                              —
                            </span>
                          ),
                        ]),
                    task.clientId ? (
                      <Link
                        key="client"
                        href={`/clients/${task.clientId}`}
                        className="text-muted hover:underline"
                      >
                        {clientName}
                      </Link>
                    ) : (
                      <span key="client" className="text-muted">
                        —
                      </span>
                    ),
                    projectName ? (
                      <div key="project">
                        <span>{projectName}</span>
                        <p className="text-xs text-muted">
                          {KIND_LABEL[projectKind ?? "one_off"]}
                        </p>
                      </div>
                    ) : (
                      <span key="project" className="text-muted">
                        —
                      </span>
                    ),
                    <span
                      key="created"
                      className="whitespace-nowrap text-muted"
                    >
                      {fmtDay(localDay(task.createdAt, config.timeZone))}
                    </span>,
                    task.dueDate ? (
                      // How far away it is, with the date under it (a finished task: only the date).
                      <span
                        key="due"
                        className="flex flex-col whitespace-nowrap leading-tight"
                        title={
                          urgency === "critical" || urgency === "approaching"
                            ? timeLeftLabel(task.dueDate, config.timeZone)
                            : undefined
                        }
                      >
                        {task.status !== "done" && (
                          <span
                            className={
                              urgency === "critical"
                                ? "font-medium text-red-600 dark:text-red-400"
                                : urgency === "approaching"
                                  ? "font-medium text-amber-700 dark:text-amber-400"
                                  : undefined
                            }
                          >
                            {dueIn(task.dueDate, today)}
                          </span>
                        )}
                        <span className={task.status === "done" ? undefined : "text-xs text-muted"}>
                          {fmtDay(task.dueDate)}
                        </span>
                      </span>
                    ) : (
                      <span key="due" className="text-muted">
                        —
                      </span>
                    ),
                    ...(tab === "completed"
                      ? [
                          <span key="completed" className="whitespace-nowrap text-muted">
                            {task.doneAt ? fmtDateTime(task.doneAt, config.timeZone) : "—"}
                          </span>,
                        ]
                      : []),
                  ],
                  actions: task.deletedAt ? (
                    manage ? (
                      <>
                        <RestoreTaskButton compact taskId={task.id} title={label} />
                        <PurgeTaskButton
                          compact
                          taskId={task.id}
                          title={label}
                        />
                      </>
                    ) : null
                  ) : (
                    <>
                      {task.status === "done" && (
                        <ReopenTaskButton compact taskId={task.id} title={label} />
                      )}
                      {task.status !== "review" && task.status !== "done" && (
                      <TimerControls
                        compact
                        taskId={task.id}
                        title={label}
                        lockedTo={
                          task.assigneeId && task.assigneeId !== me.id && !manage
                            ? (assigneeName ?? "someone else")
                            : null
                        }
                        takeOverFrom={
                          task.assigneeId && task.assigneeId !== me.id && manage
                            ? (assigneeName ?? "someone else")
                            : null
                        }
                        done={false}
                        runningSince={
                          mine?.taskId === task.id
                            ? mine.startedAt.toISOString()
                            : null
                        }
                        otherTask={
                          mine && mineTask && mine.taskId !== task.id
                            ? { id: mineTask.id, title: mineTask.title }
                            : null
                        }
                      />
                      )}
                      {canReviewTask(auth, task) && (
                        <ReviewActions taskId={task.id} title={label} />
                      )}
                      {
                        <TaskMenu
                          canManage={manage}
                          task={{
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
                            blocked: !!task.blockedAt && task.status !== "done",
                          }}
                          clients={clients}
                          users={users}
                          projects={projects}
                        />
                      }
                    </>
                  ),
                  // Every task opens in the side panel on the right.
                  details: (
                    <TaskPanel
                      item={toTaskItem({ task, clientName, assigneeName, projectName, projectKind }, panelCtx)}
                      data={panelData}
                      running={panelRunning}
                    />
                  ),
                };
              },
            )}
          />
        )}
      </TabCard>
    </div>
  );
}

export default function Home({ searchParams }: PageProps<"/tasks">) {
  const filter = searchParams.then((p) => ({
    show: typeof p.show === "string" ? p.show : undefined,
    scope: typeof p.scope === "string" ? p.scope : undefined,
    state: typeof p.state === "string" ? p.state : undefined,
    team: typeof p.team === "string" ? p.team : undefined,
    person: typeof p.person === "string" ? p.person : undefined,
  }));
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Tasks</h1>
      <Suspense fallback={<ListSkeleton />}>
        <TaskList filter={filter} />
      </Suspense>
    </div>
  );
}
