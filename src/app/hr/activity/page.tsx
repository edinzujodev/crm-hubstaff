import { redirect } from "next/navigation";

// Activity moved out of HR to its own page in the main menu.
export default function OldActivityPage() {
  redirect("/activity");
}
