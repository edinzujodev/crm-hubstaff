import { redirect } from "next/navigation";

// Config moved into HR as Task settings.
export default async function OldConfigPage({ searchParams }: PageProps<"/config">) {
  const tab = (await searchParams).tab;
  redirect(typeof tab === "string" ? `/hr/task-settings?tab=${encodeURIComponent(tab)}` : "/hr/task-settings");
}
