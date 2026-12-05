"use client";

import { Avatar } from "@/components/avatar";
import { TaskMenu } from "@/components/task-menu";
import type { TaskItem, TaskListData, TaskStatus } from "@/lib/task-list";
import { MainAction } from "./main-action";

const STATUS_WORD: Record<TaskStatus, string> = {
  todo: "Open",
  in_progress: "In progress",
  review: "On review",
  done: "Completed",
};

/** Where the task is, as one small mark: an empty ring, a half-filled one, an eye, a tick. */
export function StatusRing({ status, running }: { status: TaskStatus; running?: boolean }) {
  const word = running ? "Timer running" : STATUS_WORD[status];
  const shape =
    status === "done" ? (
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white">
        <i className="pi pi-check text-[8px]" aria-hidden />
      </span>
    ) : status === "review" ? (
      <span className="flex h-4 w-4 items-center justify-center rounded-full border-2 border-violet-500 text-violet-500">
        <i className="pi pi-eye text-[7px]" aria-hidden />
      </span>
    ) : status === "in_progress" ? (
      <span
        className={`h-4 w-4 rounded-full border-2 border-sky-500 ${running ? "animate-pulse" : ""}`}
        style={{ background: "linear-gradient(90deg, rgb(14 165 233) 50%, transparent 50%)" }}
      />
    ) : (
      <span className="h-4 w-4 rounded-full border-2 border-zinc-400" />
    );
  return (
    <span title={word} className="inline-flex shrink-0">
      {shape}
      <span className="sr-only">{word}</span>
    </span>
  );
}

const REPEAT_WORD = { weekly: "Weekly", monthly: "Monthly" } as const;

/** One task: what it is, for whom, when, and the one button for the next step. Click it for everything else. */
export function TaskRow({
  item,
  data,
  otherRunning,
  onOpen,
  selected,
}: {
  item: TaskItem;
  data: Pick<TaskListData, "clients" | "users" | "projects" | "view">;
  otherRunning: boolean;
  onOpen: () => void;
  selected: boolean;
}) {
  const meta = [
    item.repeat ? `↻ ${REPEAT_WORD[item.repeat]}` : null,
    item.repeat ? item.title : null,
    item.clientName,
    item.projectName,
  ].filter(Boolean);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Open ${item.label}`}
      onClick={(e) => {
        // Buttons, links, menus and popups inside the row do their own thing.
        if ((e.target as HTMLElement).closest("a,button,input,select,textarea,dialog,[role=menu],.p-component:not(.p-button)")) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={`group flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 transition-colors hover:bg-foreground/[0.03] focus-visible:bg-foreground/[0.05] focus-visible:outline-none has-data-pending:opacity-50 sm:flex-nowrap ${selected ? "bg-foreground/[0.05]" : ""}`}
    >
      <StatusRing status={item.status} running={!!item.runningSince} />

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" title={item.title}>
            {item.heading}
          </span>
          {item.blocked && (
            <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
              Blocked
            </span>
          )}
          {item.returned && (
            <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600 dark:text-red-400">
              Returned
            </span>
          )}
          {item.approvedAt !== null && (
            <span
              className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              title={item.approvedAt ? `Approved ${item.approvedAt}` : "Approved"}
            >
              Approved
            </span>
          )}
          {item.startsOn && (
            <span className="shrink-0 rounded-full bg-foreground/5 px-2 py-0.5 text-[11px] text-muted" title="Shows in To do from this day">
              Starts {item.startsOn}
            </span>
          )}
          {item.othersWorking > 0 && (
            <span className="shrink-0 text-[11px] text-emerald-700 dark:text-emerald-400">
              ● {item.othersWorking} working
            </span>
          )}
        </div>
        {meta.length > 0 && <p className="truncate text-xs text-muted">{meta.join(" · ")}</p>}
      </div>

      <div className="ml-7 flex shrink-0 items-center gap-3 sm:ml-0">
        {item.assigneeName ? (
          <span title={item.assigneeName} className="inline-flex">
            <Avatar name={item.assigneeName} userId={item.assigneeId} size="sm" />
          </span>
        ) : (
          <span title="Unassigned" className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-border text-muted">
            <i className="pi pi-user text-[10px]" aria-hidden />
          </span>
        )}

        <span className="w-24 text-right text-xs leading-tight">
          {data.view === "done" ? (
            <span className="text-muted">{item.completedAt?.slice(0, 10) ?? "—"}</span>
          ) : item.dueText ? (
            <>
              <span
                className={
                  item.urgency === "critical"
                    ? "font-medium text-red-600 dark:text-red-400"
                    : item.urgency === "approaching"
                      ? "font-medium text-amber-700 dark:text-amber-400"
                      : "text-muted"
                }
              >
                {item.dueText}
              </span>
              <span className="block text-[11px] text-muted">{item.dueDay}</span>
            </>
          ) : (
            <span className="text-muted">{item.dueDay ?? ""}</span>
          )}
        </span>

        <span className="flex min-w-24 justify-end">
          <MainAction item={item} otherRunning={otherRunning} />
        </span>

        <span className="w-8">
          {!item.deleted && (
            <TaskMenu
              canManage={item.canManage}
              task={item.menu}
              clients={data.clients}
              users={data.users}
              projects={data.projects}
            />
          )}
        </span>
      </div>
    </div>
  );
}
