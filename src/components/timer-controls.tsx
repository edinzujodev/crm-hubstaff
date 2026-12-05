"use client";

import { Button } from "@/components/ui";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { finishTask, setTaskStatus, startTask } from "@/app/actions";
import { helper } from "@/lib/helper-client";
import { notify, notifyFinished } from "@/lib/toast";

type Props = {
  taskId: number;
  title: string;
  /** Name of the person the task is assigned to, when that isn't you. Only they can start it. */
  lockedTo?: string | null;
  /** Name of the person the task is assigned to, when you manage it: starting it makes it yours ("Take over"). */
  takeOverFrom?: string | null;
  done: boolean;
  /** Start time of the current user's open session on this task, if any. */
  runningSince: string | null;
  /** The current user's open session on another task, if any. */
  otherTask: { id: number; title: string } | null;
  compact?: boolean;
};

function elapsed(since: string) {
  const s = Math.max(0, Math.floor((Date.now() - new Date(since).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function TimerControls({ taskId, title, lockedTo, takeOverFrom, done, runningSince, otherTask, compact }: Props) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [nextId, setNextId] = useState<number | null>(null);
  const [, tick] = useState(0);

  useEffect(() => {
    if (!runningSince) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [runningSince]);

  const onStart = () =>
    startTransition(async () => {
      setMessage(null);
      const res = await startTask(taskId);
      if (!res.ok) return setMessage({ tone: "error", text: res.error });
      notify({
        message: res.data.takenFrom ? `Task taken over from ${res.data.takenFrom}` : "Timer started",
        detail: res.data.takenFrom ? `${title} is now yours. Timer started.` : title,
      });
      const h = await helper.start(res.data.hubstaffTaskId);
      if (h.ok) setMessage({ tone: "ok", text: "Hubstaff timer started." });
      else if (h.reason === "not_running")
        setMessage({
          tone: "warn",
          text: `Session started. The Hubstaff helper isn't running, so start task #${res.data.hubstaffTaskId} in the Hubstaff app.`,
        });
      else
        setMessage({
          tone: "warn",
          text: `Session started, but the helper said: ${h.detail ?? "error"}. Start the task in Hubstaff.`,
        });
    });

  const onFinish = () =>
    startTransition(async () => {
      setMessage(null);
      const h = await helper.stop();
      const res = await finishTask();
      if (!res.ok) return setMessage({ tone: "error", text: res.error });
      notify({ message: "Timer stopped", detail: title });
      const parts = [
        h.ok ? "Hubstaff timer stopped." : "Session stopped. Stop the timer in the Hubstaff app if it's still running.",
      ];
      if (res.data.syncError) parts.push(`Sync failed: ${res.data.syncError}`);
      else parts.push("Hours synced; Hubstaff can take up to ~20 min to report the last minutes.");
      setMessage({ tone: h.ok && !res.data.syncError ? "ok" : "warn", text: parts.join(" ") });
    });

  // Marks the task done (stopping the timer first if it runs here). A repeating task creates its next copy.
  const onFinishTask = () =>
    startTransition(async () => {
      setMessage(null);
      setNextId(null);
      if (runningSince) {
        await helper.stop();
        const stopped = await finishTask();
        if (!stopped.ok) return setMessage({ tone: "error", text: stopped.error });
      }
      const res = await setTaskStatus(taskId, "done");
      if (!res.ok) return setMessage({ tone: "error", text: res.error });
      setNextId(res.data.nextTaskId);
      setMessage({ tone: "ok", text: res.data.inReview ? "Sent to your team lead for review." : "Task completed." });
      notifyFinished({ taskId, title, ...res.data });
    });

  const toneClass = {
    ok: "text-emerald-700 dark:text-emerald-400",
    warn: "text-amber-700 dark:text-amber-400",
    error: "text-red-600 dark:text-red-400",
  };

  return (
    <div className={compact ? "flex items-center gap-2" : "space-y-2"}>
      <div className="flex items-center gap-2">
        {runningSince && (
          <span
            suppressHydrationWarning
            className="text-sm tabular-nums text-emerald-700 dark:text-emerald-400"
          >
            {elapsed(runningSince)}
          </span>
        )}
        {runningSince ? (
          <Button size="small" onClick={onFinish} disabled={pending} severity="danger">
            Stop
          </Button>
        ) : (
          <Button
            size="small"
            severity="success"
            className="shrink-0 whitespace-nowrap"
            onClick={onStart}
            disabled={pending || done || !!lockedTo}
            title={
              lockedTo
                ? `Assigned to ${lockedTo}. Only they can start it. A team lead can reassign it.`
                : takeOverFrom
                  ? `Assigned to ${takeOverFrom}. Starting it makes it yours and stops their timer on it.`
                  : otherTask
                  ? `Stops your session on "${otherTask.title}"`
                  : undefined
            }
          >
            {takeOverFrom ? "Take over" : otherTask ? "Switch here" : "Start"}
          </Button>
        )}
        <Button size="small" onClick={onFinishTask} disabled={pending || done} severity="success" outlined>
          Complete
        </Button>
      </div>
      {message && !compact && (
        <p className={`text-sm ${toneClass[message.tone]}`}>
          {message.text}
          {nextId && (
            <>
              {" "}
              <Link className="underline" href={`/tasks/${nextId}`}>
                Open it
              </Link>
            </>
          )}
        </p>
      )}
      {message && compact && message.tone !== "ok" && (
        <span className={`text-xs ${toneClass[message.tone]}`} title={message.text}>
          ⚠
        </span>
      )}
    </div>
  );
}
