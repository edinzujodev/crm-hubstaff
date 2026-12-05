"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { OverlayPanel } from "primereact/overlaypanel";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { NewTaskForm } from "@/components/new-task-form";
import { Popover } from "@/components/popover";
import { TaskPeopleFilter } from "@/components/task-people-filter";
import { TaskScopeToggle } from "@/components/task-scope-toggle";
import { TimerControls } from "@/components/timer-controls";
import { InputText } from "@/components/ui";
import type { TaskItem, TaskListData } from "@/lib/task-list";
import { DUE_GROUPS, type DueGroup, type TaskView } from "@/lib/task-views";
import { saveGroupChoice } from "./group-cookie";
import { TaskDrawer } from "./task-drawer";
import { TaskRow } from "./task-row";

const VIEW_LABEL: Record<TaskView, string> = {
  todo: "To do",
  review: "Review",
  done: "Done",
  recurring: "Recurring",
  trash: "Trash",
};
const GROUP_LABEL: Record<DueGroup, string> = {
  overdue: "Overdue",
  today: "Today",
  week: "Next 7 days",
  later: "Later",
  none: "No due date",
};
const EMPTY: Record<TaskView, string> = {
  todo: "Nothing to do here. Nice.",
  review: "Nothing is waiting for review.",
  done: "No completed tasks yet.",
  trash: "The trash is empty.",
  recurring: "",
};
const PAGE = 60;

type Quick = "critical" | "blocked" | "recurring";
const QUICK: { key: Quick; label: string; icon: string; test: (t: TaskItem) => boolean }[] = [
  { key: "critical", label: "Critical", icon: "pi-exclamation-triangle", test: (t) => t.urgency === "critical" },
  { key: "blocked", label: "Blocked", icon: "pi-ban", test: (t) => !!t.blocked },
  { key: "recurring", label: "Recurring", icon: "pi-refresh", test: (t) => !!t.repeat },
];

type Facet = "client" | "project" | "type" | "status";
const FACETS: { key: Facet; label: string; of: (t: TaskItem) => string }[] = [
  { key: "client", label: "Client", of: (t) => t.clientName ?? "No client" },
  { key: "project", label: "Project", of: (t) => t.projectName ?? "No project" },
  { key: "type", label: "Type", of: (t) => (t.repeat === "weekly" ? "Weekly" : t.repeat === "monthly" ? "Monthly" : "One-time") },
  { key: "status", label: "Status", of: (t) => (t.status === "in_progress" ? "In progress" : t.status === "todo" ? "Not started" : t.status === "review" ? "On review" : "Completed") },
];

function Chip({ on, onClick, children, count }: { on: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
        on ? "border-primary bg-primary/10 text-primary" : "border-border text-muted hover:bg-foreground/5 hover:text-foreground"
      }`}
    >
      {children}
      {count !== undefined && <span className="tabular-nums opacity-70">{count}</span>}
    </button>
  );
}

/** The task list: three lists, a search, one Filter button, quick chips, and a side panel for the details. */
export function TaskBoard({
  data,
  grouped: groupedAtFirst,
  recurring,
}: {
  data: TaskListData;
  grouped: boolean;
  /** The repeating series table, built on the server (Recurring view only). */
  recurring?: ReactNode;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState<Quick[]>([]);
  const [picked, setPicked] = useState<Record<Facet, string[]>>({ client: [], project: [], type: [], status: [] });
  const [grouped, setGrouped] = useState(groupedAtFirst);
  const [openId, setOpenId] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const filterPanel = useRef<OverlayPanel>(null);
  const filterButton = useRef<HTMLButtonElement>(null);

  const { view, items } = data;
  const people = params.get("person") || params.get("team");

  const facetOptions = useMemo(
    () =>
      FACETS.map((f) => {
        const count = new Map<string, number>();
        for (const t of items) count.set(f.of(t), (count.get(f.of(t)) ?? 0) + 1);
        return { ...f, options: [...count].sort((a, b) => a[0].localeCompare(b[0])) };
      }).filter((f) => f.options.length > 1 || picked[f.key].length),
    [items, picked],
  );
  const filterCount = Object.values(picked).reduce((n, v) => n + v.length, 0);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter(
    (t) =>
      (view !== "todo" || quick.every((q) => QUICK.find((x) => x.key === q)!.test(t))) &&
      FACETS.every((f) => !picked[f.key].length || picked[f.key].includes(f.of(t))) &&
      (!words.length ||
        words.every((w) =>
          [t.heading, t.title, t.clientName, t.projectName, t.assigneeName ?? "unassigned"]
            .join(" ")
            .toLowerCase()
            .includes(w),
        )),
  );
  const page = shown.slice(0, limit);
  const sections: { key: string; label: string | null; rows: TaskItem[] }[] =
    view === "todo" && grouped
      ? DUE_GROUPS.map((g) => ({ key: g, label: GROUP_LABEL[g], rows: page.filter((t) => t.group === g) })).filter(
          (s) => s.rows.length,
        )
      : [{ key: "all", label: null, rows: page }];

  const open = items.find((t) => t.id === openId) ?? null;
  const viewHref = (v: TaskView) => {
    const q = new URLSearchParams(params.toString());
    if (v === "todo") q.delete("view");
    else q.set("view", v);
    return q.size ? `/tasks2?${q}` : "/tasks2";
  };
  const setGroup = (on: boolean) => {
    setGrouped(on);
    saveGroupChoice(on);
  };
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-4">
      {/* The timer you have running, always in reach. */}
      {data.running && (
        <div className="card flex flex-wrap items-center gap-3 border-emerald-500/50 px-4 py-2.5 text-sm">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <span className="min-w-0 flex-1 truncate">
            Working on{" "}
            {items.some((t) => t.id === data.running!.id) ? (
              <button type="button" onClick={() => setOpenId(data.running!.id)} className="cursor-pointer font-medium hover:underline">
                {data.running.label}
              </button>
            ) : (
              <Link href={`/tasks/${data.running.id}`} className="font-medium hover:underline">
                {data.running.label}
              </Link>
            )}
          </span>
          {data.running.stale && (
            <span className="text-xs text-amber-700 dark:text-amber-400">Open for a long time. Forgot to stop?</span>
          )}
          <TimerControls
            compact
            taskId={data.running.id}
            title={data.running.label}
            done={false}
            runningSince={data.running.since}
            otherTask={null}
          />
        </div>
      )}

      <div className="card overflow-hidden">
        {/* Lists, and what to do here. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 pt-3">
          <nav className="-mb-px flex gap-4" aria-label="Task lists">
            {data.views.map((v) => (
              <Link
                key={v}
                href={viewHref(v)}
                onClick={() => {
                  setOpenId(null);
                  setLimit(PAGE);
                }}
                aria-current={v === view ? "page" : undefined}
                className={`flex items-center gap-1.5 border-b-2 pb-2.5 text-sm font-medium transition-colors ${
                  v === view ? "border-foreground text-foreground" : "border-transparent text-muted hover:text-foreground"
                }`}
              >
                {v === "trash" && <i className="pi pi-trash text-xs" aria-hidden />}
                {v === "recurring" && <i className="pi pi-refresh text-xs" aria-hidden />}
                {VIEW_LABEL[v]}
                {(v === "todo" || v === "review") && data.counts[v] > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                      v === "review" && data.counts.review > 0 ? "bg-violet-500/15 text-violet-600 dark:text-violet-400" : "bg-foreground/10"
                    }`}
                  >
                    {data.counts[v]}
                  </span>
                )}
              </Link>
            ))}
          </nav>
          {!data.isWorker && (
            <div className="mb-2 ml-auto">
              <NewTaskForm clients={data.clients} users={data.users} projects={data.projects} templates={data.templates} />
            </div>
          )}
        </div>

        {view === "recurring" ? (
          recurring
        ) : (
          <>
        {/* Narrow it down. */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
          <span className="relative w-full sm:w-64">
            <i className="pi pi-search pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted" aria-hidden />
            <InputText
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks"
              aria-label="Search tasks"
              className="w-full !pl-8"
            />
          </span>
          {!data.isWorker && <TaskScopeToggle scope={data.scope} teamLabel={data.teamLabel} />}
          <button
            ref={filterButton}
            type="button"
            onClick={(e) => filterPanel.current?.toggle(e)}
            className={`inline-flex h-[2.15rem] cursor-pointer items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-foreground/5 ${
              filterCount || people ? "border-primary text-primary" : "border-border"
            }`}
          >
            <i className="pi pi-sliders-h text-xs" aria-hidden />
            Filter
            {filterCount + (people ? 1 : 0) > 0 && <span className="tabular-nums">· {filterCount + (people ? 1 : 0)}</span>}
          </button>
          <Popover panel={filterPanel} anchor={filterButton} className="p-3">
            <div className="w-72 space-y-4 text-sm">
              {!data.isWorker && (data.peopleOptions.length > 0 || data.teamOptions.length > 0) && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted">Person</p>
                  <div className="flex flex-wrap gap-2 [&_select]:w-full">
                    <TaskPeopleFilter teams={data.teamOptions} people={data.peopleOptions} team={data.team} person={data.person} />
                  </div>
                </div>
              )}
              {facetOptions.map((f) => (
                <div key={f.key} className="space-y-1.5">
                  <p className="text-xs font-medium text-muted">{f.label}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {f.options.map(([value, n]) => (
                      <Chip
                        key={value}
                        on={picked[f.key].includes(value)}
                        count={n}
                        onClick={() => setPicked((p) => ({ ...p, [f.key]: flip(p[f.key], value) }))}
                      >
                        {value}
                      </Chip>
                    ))}
                  </div>
                </div>
              ))}
              {!facetOptions.length && data.isWorker && <p className="text-muted">Nothing to filter by in this list.</p>}
              {(filterCount > 0 || people) && (
                <button
                  type="button"
                  onClick={() => {
                    setPicked({ client: [], project: [], type: [], status: [] });
                    if (people) {
                      const q = new URLSearchParams(params.toString());
                      q.delete("team");
                      q.delete("person");
                      router.replace(q.size ? `/tasks2?${q}` : "/tasks2");
                    }
                  }}
                  className="cursor-pointer text-xs font-medium text-primary hover:underline"
                >
                  Clear all filters
                </button>
              )}
            </div>
          </Popover>

          {view === "todo" && (
            <div className="ml-auto flex items-center gap-1 rounded-md border border-border p-0.5 text-xs" role="group" aria-label="Layout">
              {[
                [true, "pi-calendar", "Group by due date"],
                [false, "pi-list", "One list"],
              ].map(([on, icon, label]) => (
                <button
                  key={String(on)}
                  type="button"
                  onClick={() => setGroup(on as boolean)}
                  aria-pressed={grouped === on}
                  title={label as string}
                  className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded ${
                    grouped === on ? "bg-foreground/10 text-foreground" : "text-muted hover:text-foreground"
                  }`}
                >
                  <i className={`pi ${icon} text-xs`} aria-hidden />
                  <span className="sr-only">{label as string}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Quick slices of the To do list, and the filters in use. */}
        {(view === "todo" || filterCount > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2">
            {view === "todo" &&
              QUICK.map((q) => {
                const n = items.filter(q.test).length;
                if (!n && !quick.includes(q.key)) return null;
                return (
                  <Chip key={q.key} on={quick.includes(q.key)} count={n} onClick={() => setQuick((cur) => flip(cur, q.key))}>
                    <i
                      className={`pi ${q.icon} text-[10px] ${q.key === "critical" && !quick.includes(q.key) ? "text-red-500" : ""}`}
                      aria-hidden
                    />
                    {q.label}
                  </Chip>
                );
              })}
            {FACETS.flatMap((f) =>
              picked[f.key].map((v) => (
                <Chip key={`${f.key}:${v}`} on onClick={() => setPicked((p) => ({ ...p, [f.key]: flip(p[f.key], v) }))}>
                  <span className="opacity-70">{f.label}:</span> {v}
                  <i className="pi pi-times text-[9px]" aria-hidden />
                </Chip>
              )),
            )}
            {view === "todo" && !QUICK.some((q) => items.some(q.test)) && !filterCount && (
              <span className="text-xs text-muted">Nothing critical or blocked.</span>
            )}
          </div>
        )}

        {/* The list. */}
        {shown.length === 0 ? (
          <p className="px-4 py-12 text-center text-sm text-muted">
            {items.length && (words.length || filterCount || quick.length) ? "No task matches your search or filters." : EMPTY[view]}
          </p>
        ) : (
          <div>
            {sections.map((s) => (
              <section key={s.key} aria-label={s.label ?? VIEW_LABEL[view]}>
                {s.label && (
                  <h3
                    className={`sticky top-0 z-[1] flex items-center gap-2 border-b border-border bg-surface/95 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide backdrop-blur ${
                      s.key === "overdue" ? "text-red-600 dark:text-red-400" : "text-muted"
                    }`}
                  >
                    {s.label}
                    <span className="font-normal tabular-nums">{s.rows.length}</span>
                  </h3>
                )}
                <div className="divide-y divide-border">
                  {s.rows.map((t) => (
                    <TaskRow
                      key={t.id}
                      item={t}
                      data={data}
                      selected={t.id === openId}
                      otherRunning={!!data.running && data.running.id !== t.id}
                      onOpen={() => setOpenId(t.id)}
                    />
                  ))}
                </div>
              </section>
            ))}
            {shown.length > limit && (
              <div className="border-t border-border px-4 py-3 text-center">
                <button
                  type="button"
                  onClick={() => setLimit((n) => n + PAGE)}
                  className="cursor-pointer text-sm font-medium text-primary hover:underline"
                >
                  Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
                </button>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>

      <TaskDrawer item={open} data={data} running={data.running} onClose={() => setOpenId(null)} />
    </div>
  );
}
