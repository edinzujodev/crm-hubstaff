import { redirect } from "next/navigation";

// Templates now live on HR → Task settings.
export default function TemplatesPage() {
  redirect("/hr/task-settings");
}
