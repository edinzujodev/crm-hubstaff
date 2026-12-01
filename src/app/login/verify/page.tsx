import { redirect } from "next/navigation";

// The authenticator code step is gone: signing in with Google is enough.
export default function OldVerifyPage() {
  redirect("/login");
}
