import Link from "next/link";
import { DataGrid } from "@/components/data-grid";
import { InlineChecklist } from "@/components/inline-checklist";
import type { NewTaskForm } from "@/components/new-task-form";
import { SeriesMenu } from "@/components/series-menu";
import { SeriesStateFilter } from "@/components/series-state-filter";
import { config } from "@/lib/config";
import { fmtDateTime, fmtDay, fmtDuration, localDay } from "@/lib/format";
import { periodLabel } from "@/lib/recurring";
import type { listSeries } from "@/lib/series";
import type { SeriesState } from "@/lib/series-state";

const repeatLabel = { weekly: "Weekly", monthly: "Monthly" } as const;

export type SeriesEdit = {
  clients: { id: number; name: string }[];
  users: { id: number; name: string }[];
  projects: React.ComponentProps<typeof NewTaskForm>["projects"];
  taskOf: (
    id: number,
  ) => React.ComponentProps<typeof SeriesMenu>["task"] | null;
};

/** Repeating tasks: one row per series, with its copies inside. Shared by /tasks and /tasks2. */
export function SeriesTable({
  series,
  state,
  edit,
}: {
  series: Awaited<ReturnType<typeof listSeries>>;
  state: SeriesState;
  edit: SeriesEdit;
}) {
  const today = localDay(new Date(), config.timeZone);
  return (
    <DataGrid
      flush
      alwaysSearch
      toolbar={<SeriesStateFilter state={state} />}
      empty={
        state === "stopped" ? (
          "No stopped recurring tasks."
        ) : state === "active" ? (
          "No recurring tasks that are still repeating. Add a task and set its type to Weekly or Monthly."
        ) : (
          "No recurring tasks yet. Add a task and set its type to Weekly or Monthly."
        )
      }
      headers={[
        "Task",
        "Client",
        "Repeats",
        { label: "Completed", align: "right" },
        { label: "Total time", align: "right" },
        "Next due",
      ]}
      rows={series.map((s) => {
        const task = edit.taskOf(s.latestTaskId);
        const history = [...s.history].reverse();
        return {
          key: s.id,
          cells: [
            <Link
              key="t"
              href={`/recurring/${s.id}`}
              className="font-medium hover:underline"
            >
              {s.title}
            </Link>,
            s.clientId ? (
              <Link
                key="c"
                href={`/clients/${s.clientId}`}
                className="text-muted hover:underline"
              >
                {s.clientName}
              </Link>
            ) : (
              "—"
            ),
            s.repeat ? (
              <span key="r" className="badge">
                {repeatLabel[s.repeat]}
              </span>
            ) : (
              <span key="r" className="badge text-muted">
                Stopped
              </span>
            ),
            <span key="d" className="tabular-nums">
              {s.done} / {s.occurrences}
            </span>,
            <span key="tt" className="tabular-nums">
              {s.trackedSeconds ? fmtDuration(s.trackedSeconds) : "—"}
            </span>,
            <span key="n" className="text-muted">
              {s.nextDue ? fmtDay(s.nextDue) : "—"}
            </span>,
          ],
          actions: task ? (
            <SeriesMenu
              seriesId={s.id}
              task={task}
              clients={edit.clients}
              users={edit.users}
              projects={edit.projects}
            />
          ) : null,
          details: (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-muted">
                  {s.occurrences} {s.occurrences === 1 ? "copy" : "copies"} ·{" "}
                  {s.done} completed · newest first
                </p>
                <Link href={`/recurring/${s.id}`} className="text-sm underline">
                  Open full history →
                </Link>
              </div>
              <DataGrid
                plain
                headers={[
                  "Period",
                  "Due",
                  "Status",
                  "Assignee",
                  "Completed on",
                  { label: "Time", align: "right" },
                ]}
                rows={history.map((o) => ({
                  key: o.id,
                  cells: [
                    <div key="p">
                      <Link
                        href={`/tasks/${o.id}`}
                        className="font-medium hover:underline"
                      >
                        {s.repeat && o.dueDate
                          ? periodLabel(s.repeat, o.dueDate)
                          : o.title}
                      </Link>
                      {o.startDate &&
                        o.startDate > today &&
                        o.status !== "done" && (
                          <span className="badge ml-2 text-muted">
                            Starts {fmtDay(o.startDate)}
                          </span>
                        )}
                      {o.checklist.length > 0 && o.status !== "done" && (
                        <div className="mt-1">
                          <InlineChecklist items={o.checklist} canTick />
                        </div>
                      )}
                    </div>,
                    <span key="due" className="text-muted">
                      {o.dueDate ? fmtDay(o.dueDate) : "—"}
                    </span>,
                    <span key="s" className="badge">
                      {o.status === "done"
                        ? "Completed"
                        : o.status === "review"
                          ? "On review"
                          : o.status === "in_progress"
                            ? "In progress"
                            : "Open"}
                    </span>,
                    <span key="a" className="text-muted">
                      {o.assigneeName ?? "—"}
                    </span>,
                    <span key="f" className="text-muted">
                      {o.doneAt ? fmtDateTime(o.doneAt, config.timeZone) : "—"}
                    </span>,
                    <span key="tm" className="tabular-nums">
                      {o.trackedSeconds ? fmtDuration(o.trackedSeconds) : "—"}
                    </span>,
                  ],
                }))}
              />
            </div>
          ),
        };
      })}
    />
  );
}
