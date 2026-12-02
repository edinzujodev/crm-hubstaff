import { createHash, randomBytes } from "node:crypto";
import { connection } from "next/server";
import { cookies } from "next/headers";
import { getAuth } from "@/lib/auth";
import { CALENDAR_SCOPE } from "@/lib/google-calendar";
import { googleRedirectUri } from "@/lib/session";

const b64url = (b: Buffer) => b.toString("base64url");

/**
 * Connect the company Google Calendar (super admins only): send them to Google to allow read-only access to their
 * calendar. Google sends them back to the sign-in callback (already registered with Google), which sees the
 * `oauth_purpose` cookie and stores the connection instead of signing in.
 */
export async function GET(request: Request) {
  await connection();
  const auth = await getAuth();
  if (!auth || auth.role !== "super_admin") return Response.redirect(new URL("/", request.url));

  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());

  const jar = await cookies();
  const opts = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/api/auth", maxAge: 600 };
  jar.set("oauth_state", state, opts);
  jar.set("oauth_verifier", verifier, opts);
  jar.set("oauth_purpose", "calendar", opts);

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(request),
    response_type: "code",
    scope: `openid email ${CALENDAR_SCOPE}`,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Offline + consent: Google hands out a refresh token, so the calendar keeps working without anyone signed in.
    access_type: "offline",
    prompt: "consent select_account",
  }).toString();
  return Response.redirect(url);
}
