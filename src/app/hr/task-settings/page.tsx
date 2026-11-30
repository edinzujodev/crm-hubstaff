import { connection } from "next/server";
import { HrSuspense, HrTabs } from "@/components/hr-tabs";
import { LinkTabs } from "@/components/link-tabs";
import { UrgencyLevelsForm } from "@/components/urgency-levels-form";
import { TemplateManager } from "@/components/template-manager";
import { pageGuard } from "@/lib/auth";
import { listTemplates } from "@/lib/templates";
import { getLevels } from "@/lib/urgency-settings";

const TABS = [
  { key: "templates", label: "Templates" },
  { key: "urgency", label: "Urgency levels" },
];

/** Task templates and urgency levels (what used to be Config), for super admins and team leaders. */
async function TaskSettingsContent({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await connection();
  const auth = await pageGuard("super_admin", "leader");
  const wanted = (await searchParams).tab;
  const active = Math.max(0, TABS.findIndex((t) => t.key === wanted));

  return (
    <HrTabs auth={auth} active="task-settings">
      <div className="border-b border-border px-4">
        <LinkTabs
          tabs={TABS.map((t) => ({ label: t.label, href: t.key === "templates" ? "/hr/task-settings" : `/hr/task-settings?tab=${t.key}` }))}
          active={active}
        />
      </div>
      <div className="p-4">
        {TABS[active].key === "templates" && <TemplateManager templates={await listTemplates()} />}
        {TABS[active].key === "urgency" && <UrgencyTab admin={auth.role === "super_admin"} />}
      </div>
    </HrTabs>
  );
}

async function UrgencyTab({ admin }: { admin: boolean }) {
  const levels = await getLevels();
  return (
    <section className="space-y-5">
      <p className="text-xs text-muted">
        How many hours before its due date a task becomes Critical or Approaching. The same for every team.
      </p>
      {admin ? (
        <UrgencyLevelsForm approachingHours={levels.approachingHours} criticalHours={levels.criticalHours} />
      ) : (
        <p className="text-sm">
          Critical under {levels.criticalHours} hours, Approaching under {levels.approachingHours} hours. Only the super
          admin can change this.
        </p>
      )}
    </section>
  );
}

export default function TaskSettingsPage({ searchParams }: PageProps<"/hr/task-settings">) {
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Task settings</h1>
      <HrSuspense rows={3}>
        <TaskSettingsContent searchParams={searchParams} />
      </HrSuspense>
    </div>
  );
}
