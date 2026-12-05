import { inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { db, schema } from "@/db";
import { ListSkeleton } from "@/components/page-skeleton";
import { SeriesTable } from "@/components/series-table";
import { TaskBoard } from "@/components/tasks2/task-board";
import { pageGuard } from "@/lib/auth";
import { listSeries } from "@/lib/series";
import { SERIES_STATES, type SeriesState } from "@/lib/series-state";
import { loadTaskList } from "@/lib/task-list";
import { TASK_SCOPE_COOKIE } from "@/lib/task-scope";
import { GROUP_COOKIE } from "@/components/tasks2/group-cookie";

async function Board({ params }: { params: Promise<Record<string, string | undefined>> }) {
  const [auth, p, jar] = await Promise.all([pageGuard(), params, cookies()]);
  const data = await loadTaskList(auth, {
    view: p.view,
    scope: p.scope,
    team: p.team,
    person: p.person,
    savedScope: jar.get(TASK_SCOPE_COOKIE)?.value,
  });
  // Grouping by due date is the default; "none" shows one plain list.
  const grouped = jar.get(GROUP_COOKIE)?.value !== "none";

  // Recurring: the repeating series, managed in the same table as /tasks (built here, on the server).
  let recurring = null;
  if (data.view === "recurring") {
    const series = await listSeries(auth);
    const state: SeriesState = SERIES_STATES.find((s) => s === p.state) ?? "active";
    const latest = series.length
      ? await db.select().from(schema.tasks).where(inArray(schema.tasks.id, series.map((s) => s.latestTaskId)))
      : [];
    recurring = (
      <SeriesTable
        series={series.filter((s) => (state === "all" ? true : state === "stopped" ? !s.repeat : !!s.repeat))}
        state={state}
        edit={{
          clients: data.clients,
          users: data.users,
          projects: data.projects,
          taskOf: (id) => {
            const t = latest.find((x) => x.id === id);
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
    );
  }
  return <TaskBoard data={data} grouped={grouped} recurring={recurring} />;
}

/** The tasks list, simpler: three lists, one filter button, one action per row, details in a side panel. */
export default function Tasks2({ searchParams }: PageProps<"/tasks2">) {
  const params = searchParams.then((p) =>
    Object.fromEntries(
      ["view", "scope", "team", "person", "state"].map((k) => [k, typeof p[k] === "string" ? (p[k] as string) : undefined]),
    ),
  );
  return (
    <div className="space-y-4">
      <h1 className="sr-only">Tasks</h1>
      <Suspense fallback={<ListSkeleton />}>
        <Board params={params} />
      </Suspense>
    </div>
  );
}
