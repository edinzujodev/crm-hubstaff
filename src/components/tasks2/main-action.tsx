"use client";

import { useTransition } from "react";
import { startTask } from "@/app/actions";
import { RestoreTaskButton } from "@/components/restore-task-button";
import { ReviewActions } from "@/components/review-actions";
import { TimerControls } from "@/components/timer-controls";
import { Button } from "@/components/ui";
import { helper } from "@/lib/helper-client";
import type { TaskItem } from "@/lib/task-list";
import { notify } from "@/lib/toast";

/**
 * The buttons a row gets: the next step with the task. Start it; Stop or Complete the one your timer runs on;
 * Approve or Return one waiting for your review; restore one from the trash. The rest is in the side panel and ⋯.
 */
export function MainAction({ item, otherRunning }: { item: TaskItem; otherRunning: boolean }) {
  const [pending, start] = useTransition();

  if (item.deleted) return item.canManage ? <RestoreTaskButton compact taskId={item.id} title={item.label} /> : null;
  if (item.status === "done") return null;

  if (item.status === "review") return item.canReview ? <ReviewActions taskId={item.id} title={item.label} /> : null;

  // Your timer runs on it: the time so far, Stop and Complete.
  if (item.runningSince)
    return (
      <TimerControls
        compact
        taskId={item.id}
        title={item.label}
        done={false}
        runningSince={item.runningSince}
        otherTask={null}
      />
    );

  // Assigned to someone else: only they can start it. Say so, rather than leave the row without a button.
  if (item.lockedTo)
    return (
      <span
        className="inline-flex items-center gap-1 text-xs text-muted"
        title={`Assigned to ${item.lockedTo}. Only they can start it; reassign it from the ⋯ menu.`}
      >
        <i className="pi pi-lock text-[10px]" aria-hidden />
        {item.lockedTo.split(" ")[0]}&apos;s
      </span>
    );

  return (
    <Button
      size="small"
      severity="success"
      outlined
      className="shrink-0 whitespace-nowrap"
      disabled={pending}
      title={
        item.takeOverFrom
          ? `Assigned to ${item.takeOverFrom}. Starting it makes it yours and stops their timer on it.`
          : otherRunning
            ? "Stops your timer on the other task"
            : undefined
      }
      onClick={() =>
        start(async () => {
          const res = await startTask(item.id);
          if (!res.ok) return notify({ message: "Could not start", detail: res.error, tone: "error" });
          const h = await helper.start(res.data.hubstaffTaskId);
          notify(
            h.ok
              ? res.data.takenFrom
                ? { message: `Task taken over from ${res.data.takenFrom}`, detail: `${item.label} is now yours. Timer started.` }
                : { message: "Timer started", detail: item.label }
              : {
                  message: "Timer started here only",
                  detail:
                    h.reason === "not_running"
                      ? `The Hubstaff helper isn't running: start task #${res.data.hubstaffTaskId} in the Hubstaff app.`
                      : `The helper said: ${h.detail ?? "error"}. Start the task in Hubstaff.`,
                  tone: "error",
                },
          );
        })
      }
    >
      {item.takeOverFrom ? "Take over" : otherRunning ? "Switch" : "Start"}
    </Button>
  );
}
