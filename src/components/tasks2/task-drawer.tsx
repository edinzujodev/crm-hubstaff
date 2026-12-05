"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { NextPeriodButton } from "@/components/next-period-button";
import { PurgeTaskButton } from "@/components/purge-task-button";
import { ReopenTaskButton } from "@/components/reopen-task-button";
import { RestoreTaskButton } from "@/components/restore-task-button";
import { ReviewActions } from "@/components/review-actions";
import { TaskChecklist } from "@/components/task-checklist";
import { TaskMenu } from "@/components/task-menu";
import { TimerControls } from "@/components/timer-controls";
import { SidePanel } from "@/components/side-panel";
import type { TaskItem, TaskListData } from "@/lib/task-list";
import { StatusRing } from "./task-row";

const STATUS_WORD = { todo: "Open", in_progress: "In progress", review: "On review", done: "Completed" } as const;
const REPEAT_WORD = { weekly: "Weekly", monthly: "Monthly" } as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </>
  );
}

type PanelData = { clients: TaskListData["clients"]; users: TaskListData["users"]; projects: TaskListData["projects"] };

/** A right-hand side panel for a task list. */
export function TaskDrawer({
  item,
  data,
  running,
  onClose,
}: {
  item: TaskItem | null;
  data: PanelData;
  running: TaskListData["running"];
  onClose: () => void;
}) {
  return (
    <SidePanel visible={!!item} onClose={onClose}>
      {item && <TaskPanel item={item} data={data} running={running} />}
    </SidePanel>
  );
}

/** Everything about one task: its details, checklist, why it's blocked or returned, and all actions. */
export function TaskPanel({
  item,
  data,
  running,
}: {
  item: TaskItem;
  data: PanelData;
  running: TaskListData["running"];
}) {
  return (
        // Keyed: switching to another task starts its checklist and forms afresh.
        <div key={item.id} className="space-y-5 text-sm">
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-xs font-medium text-muted">
              <StatusRing status={item.status} running={!!item.runningSince} />
              {item.deleted ? "In trash" : item.runningSince ? "Timer running" : STATUS_WORD[item.status]}
            </p>
            <h2 className="text-lg font-semibold leading-snug">{item.heading}</h2>
            {item.repeat && <p className="text-muted">{item.title}</p>}
          </div>

          {/* What can be done with it now. */}
          <div className="flex flex-wrap items-start gap-2">
            {item.deleted ? (
              item.canManage && (
                <>
                  <RestoreTaskButton taskId={item.id} title={item.label} />
                  <PurgeTaskButton taskId={item.id} title={item.label} />
                </>
              )
            ) : item.status === "done" ? (
              <ReopenTaskButton taskId={item.id} title={item.label} />
            ) : item.status === "review" ? (
              item.canReview ? (
                <ReviewActions taskId={item.id} title={item.label} />
              ) : (
                <p className="text-muted">Waiting for the team lead&apos;s review.</p>
              )
            ) : (
              <TimerControls
                taskId={item.id}
                title={item.label}
                lockedTo={item.lockedTo}
                takeOverFrom={item.takeOverFrom}
                done={false}
                runningSince={item.runningSince}
                otherTask={running && running.id !== item.id ? { id: running.id, title: running.label } : null}
              />
            )}
            {!item.deleted && (
              <span className="ml-auto">
                <TaskMenu
                  canManage={item.canManage}
                  task={item.menu}
                  clients={data.clients}
                  users={data.users}
                  projects={data.projects}
                />
              </span>
            )}
          </div>

          {item.lockedTo && !item.deleted && (item.status === "todo" || item.status === "in_progress") && (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <i className="pi pi-lock text-[10px]" aria-hidden />
              Assigned to {item.lockedTo}: only they can start the timer. Reassign it from the ⋯ menu to work on it.
            </p>
          )}

          {item.blocked && (
            <div className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/5 p-3">
              <p className="flex items-center justify-between gap-2 font-medium text-red-600 dark:text-red-400">
                <span>
                  <i aria-hidden className="pi pi-ban mr-1.5 text-xs" />
                  Blocked
                </span>
                {item.blocked.since && <span className="text-xs font-normal">for {item.blocked.since}</span>}
              </p>
              <p className="whitespace-pre-wrap">{item.blocked.reason ?? "No reason given."}</p>
              {(item.blocked.at || item.blocked.total) && (
                <p className="text-xs text-muted">
                  {item.blocked.at && `Since ${item.blocked.at}`}
                  {item.blocked.total && ` · ${item.blocked.total}`}
                </p>
              )}
            </div>
          )}

          {item.returned && (
            <div className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/5 p-3">
              <p className="font-medium text-red-600 dark:text-red-400">
                Returned
                {item.returned.at && <span className="ml-2 text-xs font-normal">{item.returned.at}</span>}
              </p>
              <p className="whitespace-pre-wrap">{item.returned.note ?? "No reason given."}</p>
              <p className="text-xs text-muted">Fix it and press Complete again to send it for review.</p>
            </div>
          )}

          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2">
            <Fact label="Assignee">{item.assigneeName ?? <span className="text-muted">Unassigned</span>}</Fact>
            <Fact label="Client">
              {item.clientId ? (
                <Link href={`/clients/${item.clientId}`} className="hover:underline">
                  {item.clientName}
                </Link>
              ) : (
                <span className="text-muted">—</span>
              )}
            </Fact>
            <Fact label="Project">
              {item.projectName ? (
                <>
                  {item.projectName} <span className="text-muted">· {item.projectKind}</span>
                </>
              ) : (
                <span className="text-muted">—</span>
              )}
            </Fact>
            <Fact label="Type">
              {item.repeat ? (
                item.seriesId ? (
                  <Link href={`/recurring/${item.seriesId}`} className="hover:underline">
                    ↻ {REPEAT_WORD[item.repeat]}
                  </Link>
                ) : (
                  `↻ ${REPEAT_WORD[item.repeat]}`
                )
              ) : (
                "One-time"
              )}
            </Fact>
            <Fact label="Due">
              {item.dueDay ? (
                <>
                  {item.dueDay}
                  {item.dueText && (
                    <span
                      className={
                        item.urgency === "critical"
                          ? " text-red-600 dark:text-red-400"
                          : item.urgency === "approaching"
                            ? " text-amber-700 dark:text-amber-400"
                            : " text-muted"
                      }
                    >
                      {" "}
                      · {item.dueText}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-muted">No due date</span>
              )}
            </Fact>
            <Fact label="Created">{item.createdDay}</Fact>
            {item.completedAt && <Fact label="Completed on">{item.completedAt}</Fact>}
            {item.approvedAt !== null && <Fact label="Approved">{item.approvedAt || "Yes"}</Fact>}
          </dl>

          {(item.description || item.checklist.length > 0) && (
            <TaskChecklist
              taskId={item.id}
              description={item.description}
              items={item.checklist}
              canEdit={false}
              canTick={!item.deleted && item.status !== "done"}
            />
          )}

          {item.nextPeriod && <NextPeriodButton nextTaskId={item.nextPeriod.id} label={item.nextPeriod.label} />}

          <Link href={`/tasks/${item.id}`} className="inline-flex items-center gap-1 text-sm font-medium hover:underline">
            Open full page <i className="pi pi-arrow-right text-xs" aria-hidden />
          </Link>
        </div>
  );
}
