"use server";

import { and, asc, count, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireCurrentUser } from "@/lib/current-user";
import {
  authMode,
  completePendingSession,
  countFailedCode,
  createSession,
  destroySession,
  findApprovedUser,
  pendingSession,
} from "@/lib/session";
import { verifyTotp } from "@/lib/totp";
import { APPROACHING_KEY, CRITICAL_KEY } from "@/lib/urgency-settings";
import { canManageTask, getAuth, requireAuth, requireRole, requireTask } from "@/lib/auth";
import { hubstaff } from "@/lib/hubstaff";
import { canReviewTask, reviewerFor } from "@/lib/review";
import { defaultLeadDays, hubstaffSummary, topUpSeries } from "@/lib/recurring";
import { showFrom } from "@/lib/repeat-show";
import { localDay } from "@/lib/format";
import { config } from "@/lib/config";
import { resolveProject } from "@/lib/projects";
import { markDeleted, unmarkDeleted } from "@/lib/soft-delete";
import { ensureHubstaffTask, finishSession, startSession } from "@/lib/sessions";
import { backfillHubstaff, syncHubstaff, type SyncResult } from "@/lib/sync";
import { diff, labelOf, logActivity } from "@/lib/activity";

type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    refresh();
    return { ok: true, data };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(". ") };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Stand-in for Google sign-in, for development only: signs in as an approved email without a password.
 * It is off as soon as GOOGLE_CLIENT_ID is set, and never works in production.
 */
export async function mockSignIn(_prev: unknown, formData: FormData): Promise<{ error: string } | null> {
  if (authMode() !== "mock") return { error: "Simulated sign-in is turned off." };
  const user = await findApprovedUser(String(formData.get("email") ?? ""));
  if (!user) return { error: "That account isn't on the approved list. Ask a super admin to add your email in HR → People." };
  if (user.blockedAt) return { error: "That account is blocked." };
  // No authenticator code with the stand-in sign-in: two-step verification only applies to Google (twoFactorRequired).
  await createSession(user.id);
  redirect("/");
}

/** Development quick-switch between people (same rules as mockSignIn). */
export async function switchUser(formData: FormData) {
  if (authMode() !== "mock") return;
  const id = z.coerce.number().int().positive().parse(formData.get("userId"));
  const user = await db.query.users.findFirst({ where: eq(schema.users.id, id) });
  if (!user || user.blockedAt) return;
  // createSession sets the cookie, and setting a cookie in a Server Action re-renders the page already.
  await createSession(user.id);
}

export async function signOut() {
  const me = await getAuth();
  if (me) await logActivity({ action: "auth.sign_out", type: "user", id: me.user.id, label: me.user.name });
  await destroySession();
  redirect("/login");
}

const profileText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .optional()
    .transform((v) => v || null);

const profile = z.object({
  name: z.string().trim().min(1, "Name is required").max(120, "Keep the name under 120 characters"),
  jobTitle: profileText(120),
  phone: profileText(40).refine((v) => v === null || /^[+\d][\d\s()/.-]{4,}$/.test(v), "That doesn't look like a phone number"),
  birthDate: z
    .string()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1900-01-01" && v <= localDay(new Date(), config.timeZone)), "Pick a birth date in the past"),
  address: profileText(300),
});

/** The signed-in person edits their own profile. Email, role and team stay with the super admin and team leaders. */
export async function updateProfile(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    const auth = await requireAuth();
    const input = profile.parse(Object.fromEntries(formData));
    await db.update(schema.users).set(input).where(eq(schema.users.id, auth.user.id));
    return undefined;
  });
}

/** The browser crops and shrinks the photos first (see components/photo-picker), so real ones are far below these. */
const MAX_PHOTO_BYTES = 400 * 1024;
const MAX_ORIGINAL_BYTES = 900 * 1024;

const photoCrop = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().finite(),
  height: z.number().positive().finite(),
});

/** A JPEG made in the browser, as base64; it starts with FF D8 FF, so anything else is refused. */
async function jpegBase64(value: FormDataEntryValue | null, max: number): Promise<string | null> {
  if (!(value instanceof File) || !value.size) return null;
  if (value.size > max) throw new Error("That photo is too big.");
  const bytes = Buffer.from(await value.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new Error("That file isn't a photo.");
  return bytes.toString("base64");
}

/**
 * The signed-in person sets their own profile photo: "photo", the square cut out in the browser, and "crop", where
 * that square sits in the picked photo. A new photo also sends "original" (the picked photo, shrunk); placing the same
 * photo again sends "keepOriginal" instead.
 */
export async function setMyPhoto(formData: FormData): Promise<Result<{ version: number }>> {
  return run(async () => {
    const auth = await requireAuth();
    const data = await jpegBase64(formData.get("photo"), MAX_PHOTO_BYTES);
    if (!data) throw new Error("Pick a photo.");
    const original = await jpegBase64(formData.get("original"), MAX_ORIGINAL_BYTES);
    const keepOriginal = formData.get("keepOriginal") === "1";
    const rawCrop = formData.get("crop");
    const crop = typeof rawCrop === "string" && rawCrop ? photoCrop.parse(JSON.parse(rawCrop)) : null;
    const kept = keepOriginal && !original ? {} : { original };
    const version = await db.transaction(async (tx) => {
      await tx
        .insert(schema.userPhotos)
        .values({ userId: auth.user.id, data, crop, original })
        .onConflictDoUpdate({ target: schema.userPhotos.userId, set: { data, crop, ...kept, updatedAt: new Date() } });
      // A new number every time (even twice in one second), so the photo's URL changes and browsers fetch it again.
      const [me] = await tx.select({ v: schema.users.photoVersion }).from(schema.users).where(eq(schema.users.id, auth.user.id));
      const next = Math.max(Math.floor(Date.now() / 1000), (me?.v ?? 0) + 1);
      await tx.update(schema.users).set({ photoVersion: next }).where(eq(schema.users.id, auth.user.id));
      return next;
    });
    return { version };
  });
}

/** Removes the signed-in person's photo: their initials show again. */
export async function removeMyPhoto(): Promise<Result> {
  return run(async () => {
    const auth = await requireAuth();
    await db.transaction(async (tx) => {
      await tx.delete(schema.userPhotos).where(eq(schema.userPhotos.userId, auth.user.id));
      await tx.update(schema.users).set({ photoVersion: null }).where(eq(schema.users.id, auth.user.id));
    });
    return undefined;
  });
}

const MAX_CODE_TRIES = 5;

/**
 * Second step of signing in: the code from the authenticator app. Five wrong codes end the pending session, so
 * the person has to go through Google again.
 */
export async function verifySignInCode(_prev: unknown, formData: FormData): Promise<{ error: string } | null> {
  const pending = await pendingSession();
  if (!pending) redirect("/login");
  const { session, user } = pending;
  const step = user.totpSecret && user.totpEnabledAt ? verifyTotp(user.totpSecret, String(formData.get("code") ?? ""), user.totpLastStep) : null;
  if (step === null) {
    const failures = await countFailedCode(session.id);
    if (failures >= MAX_CODE_TRIES) {
      await logActivity({ action: "auth.too_many_codes", type: "user", id: user.id, label: user.name, actorId: user.id });
      await destroySession();
      redirect("/login?error=too_many_codes");
    }
    const left = MAX_CODE_TRIES - failures;
    return { error: `That code isn't right. Check the app and try again (${left} ${left === 1 ? "try" : "tries"} left).` };
  }
  await db.update(schema.users).set({ totpLastStep: step }).where(eq(schema.users.id, user.id));
  await completePendingSession();
  await logActivity({ action: "auth.sign_in", type: "user", id: user.id, label: user.name, actorId: user.id });
  redirect("/dashboard");
}

/** Onboarding step 1: the first code from the app proves it was set up right, and turns two-step verification on. */
export async function confirmTotpSetup(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    const auth = await requireAuth();
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, auth.user.id) });
    if (!user?.totpSecret) throw new Error("Reload the page to get a new QR code.");
    if (user.totpEnabledAt) return undefined;
    const step = verifyTotp(user.totpSecret, String(formData.get("code") ?? ""), null);
    if (step === null) throw new Error("That code isn't right. Type the 6 digits the app shows now; they change every 30 seconds.");
    await db.update(schema.users).set({ totpEnabledAt: new Date(), totpLastStep: step }).where(eq(schema.users.id, user.id));
    return undefined;
  });
}

/** Onboarding step 2: about you. */
export async function saveOnboardingAbout(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    const auth = await requireAuth();
    const input = profile.pick({ name: true, phone: true, birthDate: true, address: true }).parse(Object.fromEntries(formData));
    await db.update(schema.users).set(input).where(eq(schema.users.id, auth.user.id));
    return undefined;
  });
}

const companyStep = z.object({
  jobTitle: z.string().trim().min(1, "Add your job title").max(120, "Keep it under 120 characters"),
  startedOn: z
    .string()
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1950-01-01" && v <= localDay(new Date(), config.timeZone)), "Pick a start date that isn't in the future"),
});

/** Onboarding step 3: you at the company. Finishing it ends the setup; from then on the app opens normally. */
export async function finishOnboarding(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    const auth = await requireAuth();
    const input = companyStep.parse(Object.fromEntries(formData));
    await db
      .update(schema.users)
      .set({ ...input, onboardedAt: auth.user.onboardedAt ?? new Date() })
      .where(eq(schema.users.id, auth.user.id));
    return undefined;
  });
}

/**
 * A super admin turns off someone's two-step verification, e.g. after a lost phone. Their sessions end; at the
 * next sign-in they set up the app again.
 */
export async function resetTwoFactor(userId: number): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    await db
      .update(schema.users)
      .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null })
      .where(eq(schema.users.id, userId));
    await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await logActivity({ action: "user.reset_two_step", type: "user", id: userId });
    return undefined;
  });
}

/** Signs a person out on every device. They can sign in again straight away. */
export async function signOutUser(userId: number): Promise<Result> {
  return run(async () => {
    const auth = await requireRole("super_admin");
    if (userId === auth.user.id) throw new Error("Use Sign out in your own menu.");
    await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await logActivity({ action: "user.sign_out_everywhere", type: "user", id: userId });
    return undefined;
  });
}

/** Blocks a person (signed out everywhere, and no signing in) or lets them back in. Their data stays as it is. */
export async function setUserBlocked(userId: number, blocked: boolean): Promise<Result> {
  return run(async () => {
    const auth = await requireRole("super_admin");
    if (userId === auth.user.id) throw new Error("You can't block yourself.");
    await db.update(schema.users).set({ blockedAt: blocked ? new Date() : null }).where(eq(schema.users.id, userId));
    if (blocked) await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await logActivity({ action: blocked ? "user.block" : "user.unblock", type: "user", id: userId });
    return undefined;
  });
}

const newTask = z.object({
  title: z.string().trim().min(1, "Title is required"),
  clientId: z.coerce.number({ error: "Pick a client" }).int().positive("Pick a client"),
  assigneeId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  // Every task has a due date.
  dueDate: z.string({ error: "Pick a due date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a due date"),
  repeat: z.enum(["weekly", "monthly"]).optional().or(z.literal("").transform(() => undefined)),
  // Days before the due date that each new copy appears in the open lists.
  repeatLeadDays: z.coerce.number().int().min(0).max(90).optional().or(z.literal("").transform(() => undefined)),
  // When each new copy appears in the open lists: some days before due (repeatLeadDays), at the start of the week or month, or on the due day.
  repeatShow: z.enum(["days_before", "week_start", "month_start", "due_day"]).optional().or(z.literal("").transform(() => undefined)),
  // The project the task belongs to: one of the client's existing projects (projectId), or a new one by name.
  projectId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  projectName: z.string().trim().max(120).optional(),
  projectKind: z.enum(["one_off", "ongoing"]).optional().or(z.literal("").transform(() => undefined)),
  // Instructions and a checklist (one item per line), usually copied from a template.
  description: z.string().trim().max(5000).optional().transform((v) => v || undefined),
  checklist: z.string().max(5000).optional(),
  templateId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
});

/** One checklist item per non-empty line. */
function checklistLines(text: string | undefined): string[] {
  return (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 100);
}

/** The chosen project of the client, or a new one when only a name was given. */
async function pickProject(
  clientId: number,
  projectId: number | undefined,
  name: string | undefined,
  kind: "one_off" | "ongoing" | undefined,
  fallback: string,
) {
  if (!projectId) return resolveProject(clientId, name, kind, fallback);
  const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
  if (!project || project.clientId !== clientId) throw new Error("That project belongs to another client. Pick one of this client's projects.");
  return project;
}

/** Saves the task, then creates it in Hubstaff. If Hubstaff fails the task is kept and Start retries. */
export async function createTask(_prev: unknown, formData: FormData): Promise<Result<{ hubstaffError?: string }>> {
  return run(async () => {
    const auth = await requireRole("super_admin", "leader");
    const { projectId, projectName, projectKind, checklist, ...input } = newTask.parse(Object.fromEntries(formData));
    // The next due date is calculated from this one, so a repeating task needs it.
    if (input.repeat && !input.dueDate) throw new Error("A repeating task needs a due date");
    const repeatDay = input.repeat === "monthly" && input.dueDate ? Number(input.dueDate.slice(8, 10)) : undefined;
    const repeatShow = input.repeat ? (input.repeatShow ?? "days_before") : undefined;
    const repeatLeadDays = input.repeat && repeatShow === "days_before" ? (input.repeatLeadDays ?? defaultLeadDays(input.repeat)) : undefined;
    const picked = input.assigneeId
      ? await db.query.users.findFirst({ where: eq(schema.users.id, input.assigneeId) })
      : null;
    if (auth.role === "leader" && picked && !(picked.teamId !== null && auth.ledTeamIds.includes(picked.teamId))) {
      throw new Error("You can only assign tasks to people in your team.");
    }
    const teamId = picked?.teamId ?? auth.ledTeam?.id ?? null;
    const project = await pickProject(input.clientId, projectId, projectName, projectKind, input.title);
    const [created] = await db
      .insert(schema.tasks)
      .values({ ...input, projectId: project.id, repeatDay, repeatLeadDays, repeatShow, teamId })
      .returning();
    const lines = checklistLines(checklist);
    if (lines.length) {
      await db.insert(schema.taskChecklistItems).values(lines.map((text, position) => ({ taskId: created.id, position, text })));
    }
    // The first task of a repeating series is the series' id; every copy keeps it.
    const [task] = input.repeat
      ? await db.update(schema.tasks).set({ seriesId: created.id }).where(eq(schema.tasks.id, created.id)).returning()
      : [created];
    const assignee = task.assigneeId
      ? await db.query.users.findFirst({ where: eq(schema.users.id, task.assigneeId) })
      : null;
    await logActivity({ action: "task.create", type: "task", id: task.id, label: task.title });
    try {
      await ensureHubstaffTask(task, assignee ?? null);
      return {};
    } catch (e) {
      return { hubstaffError: e instanceof Error ? e.message : String(e) };
    }
  });
}

/**
 * Soft delete: the task is hidden in the CRM and its Hubstaff title gets a
 * "[SOFT-DELETED]" prefix. Nothing is removed, so Hubstaff time stays in Hubstaff
 * and in the database, but it is left out of the reports until the task is restored.
 * A running session on it is ended.
 */
export async function deleteTask(taskId: number): Promise<Result<{ hubstaffError?: string }>> {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    if (task.deletedAt) return {};
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.workSessions)
        .set({ endedAt: now, endReason: "finished" })
        .where(and(eq(schema.workSessions.taskId, taskId), isNull(schema.workSessions.endedAt)));
      await tx.update(schema.tasks).set({ deletedAt: now }).where(eq(schema.tasks.id, taskId));
    });
    await logActivity({ action: "task.delete", type: "task", id: taskId, label: task.title });
    return renameInHubstaff(task.hubstaffTaskId, markDeleted);
  });
}

export async function restoreTask(taskId: number): Promise<Result<{ hubstaffError?: string }>> {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    await db.update(schema.tasks).set({ deletedAt: null }).where(eq(schema.tasks.id, taskId));
    await logActivity({ action: "task.restore", type: "task", id: taskId, label: task.title });
    return renameInHubstaff(task.hubstaffTaskId, unmarkDeleted);
  });
}

/**
 * Marks a task as blocked (with an optional reason) or unblocks it. Anyone who can see the task can do it, since
 * the person working on it is the one who knows. A blocked task keeps its status; it only gets a flag.
 */
export async function setBlocked(taskId: number, blocked: boolean, reason?: string) {
  return run(async () => {
    const { auth, task } = await requireTask(taskId, "view");
    const clean = z.string().trim().max(500).parse(reason ?? "") || null;
    const now = new Date();
    await db.transaction(async (tx) => {
      // The history keeps one row per time the task was blocked; unblocking closes the open one.
      await tx
        .update(schema.taskBlocks)
        .set({ unblockedAt: now, unblockedById: auth.user.id })
        .where(and(eq(schema.taskBlocks.taskId, taskId), isNull(schema.taskBlocks.unblockedAt)));
      if (blocked) {
        await tx.insert(schema.taskBlocks).values({ taskId, reason: clean, blockedAt: now, blockedById: auth.user.id });
      }
      await tx
        .update(schema.tasks)
        .set(blocked ? { blockedAt: now, blockedReason: clean } : { blockedAt: null, blockedReason: null })
        .where(eq(schema.tasks.id, task.id));
    });
    return undefined;
  });
}

/**
 * Deletes a task for good. Only a task that is already in the Deleted list can go. Its sessions, checklist and
 * reviews are removed; Hubstaff time already synced stays in the mirror but is no longer tied to a task. The
 * Hubstaff task itself is left as it is (it is already marked [SOFT-DELETED]).
 */
export async function purgeTask(taskId: number) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    if (!task.deletedAt) throw new Error("Delete the task first. Only deleted tasks can be removed for good.");
    await db.transaction(async (tx) => {
      // Other copies of a recurring task point at this one: move them on to the next copy so none is left dangling.
      const rest = await tx
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .where(and(eq(schema.tasks.seriesId, taskId), ne(schema.tasks.id, taskId)))
        .orderBy(asc(schema.tasks.id));
      if (rest.length) {
        await tx.update(schema.tasks).set({ seriesId: rest[0].id }).where(inArray(schema.tasks.id, rest.map((r) => r.id)));
      }
      await tx.update(schema.tasks).set({ repeatedFromId: null }).where(eq(schema.tasks.repeatedFromId, taskId));
      await tx.update(schema.hubstaffActivities).set({ taskId: null }).where(eq(schema.hubstaffActivities.taskId, taskId));
      await tx.delete(schema.workSessions).where(eq(schema.workSessions.taskId, taskId));
      await tx.delete(schema.taskChecklistItems).where(eq(schema.taskChecklistItems.taskId, taskId));
      await tx.delete(schema.taskReviews).where(eq(schema.taskReviews.taskId, taskId));
      await tx.delete(schema.taskBlocks).where(eq(schema.taskBlocks.taskId, taskId));
      await tx.delete(schema.tasks).where(eq(schema.tasks.id, taskId));
    });
    await logActivity({ action: "task.purge", type: "task", id: taskId, label: task.title });
    return undefined;
  });
}

/** The CRM change is already saved; a Hubstaff failure is reported, not thrown. */
async function renameInHubstaff(hubstaffTaskId: number | null, rename: (title: string) => string) {
  if (!hubstaffTaskId) return {};
  try {
    await hubstaff().renameTask(hubstaffTaskId, rename);
    return {};
  } catch (e) {
    return { hubstaffError: e instanceof Error ? e.message : String(e) };
  }
}

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || undefined);

const newClient = z.object({
  name: z.string().trim().min(1, "Name is required"),
  kind: z.enum(["company", "group"]).default("company"),
  contactName: optionalText,
  email: z.email().optional().or(z.literal("").transform(() => undefined)),
  phone: optionalText,
  notes: optionalText,
  hubstaffProjectId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
});

export async function createClient(_prev: unknown, formData: FormData): Promise<Result<{ id: number }>> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = newClient.parse(Object.fromEntries(formData));
    const [client] = await db.insert(schema.clients).values(input).returning({ id: schema.clients.id });
    await logActivity({ action: "client.create", type: "client", id: client.id, label: input.name });
    return client;
  });
}

/** Adds a project to a client. */
export async function createProject(clientId: number, _prev: unknown, formData: FormData): Promise<Result<{ id: number }>> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = z
      .object({ name: z.string().trim().min(1, "Name is required").max(120), kind: z.enum(["one_off", "ongoing"]) })
      .parse(Object.fromEntries(formData));
    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
    if (!client) throw new Error("Client not found");
    const clash = await db.query.projects.findFirst({
      where: and(eq(schema.projects.clientId, clientId), sql`lower(${schema.projects.name}) = lower(${input.name})`),
    });
    if (clash) throw new Error("This client already has a project with that name.");
    const [project] = await db.insert(schema.projects).values({ clientId, ...input }).returning({ id: schema.projects.id });
    await logActivity({ action: "project.create", type: "project", id: project.id, label: `${input.name} (${client.name})` });
    return project;
  });
}

/** Renames a project or changes whether it is one-off or ongoing. */
export async function updateProject(projectId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = z
      .object({ name: z.string().trim().min(1, "Name is required").max(120), kind: z.enum(["one_off", "ongoing"]) })
      .parse(Object.fromEntries(formData));
    const project = await db.query.projects.findFirst({ where: eq(schema.projects.id, projectId) });
    if (!project) throw new Error("Project not found");
    const clash = await db.query.projects.findFirst({
      where: and(eq(schema.projects.clientId, project.clientId), sql`lower(${schema.projects.name}) = lower(${input.name})`, ne(schema.projects.id, projectId)),
    });
    if (clash) throw new Error("This client already has a project with that name.");
    await db.update(schema.projects).set(input).where(eq(schema.projects.id, projectId));
    await logActivity({ action: "project.update", type: "project", id: projectId, label: input.name, changes: diff(project, input) });
    return undefined;
  });
}

/** Deletes a project that has no tasks. With tasks it asks to move them first. */
export async function deleteProject(projectId: number): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const [{ n }] = await db.select({ n: count() }).from(schema.tasks).where(eq(schema.tasks.projectId, projectId));
    if (n > 0) {
      throw new Error(
        `${n} ${n === 1 ? "task is" : "tasks are"} in this project (deleted ones count). Move them to another project first by editing each task.`,
      );
    }
    const label = await labelOf("project", projectId);
    await db.delete(schema.projects).where(eq(schema.projects.id, projectId));
    await logActivity({ action: "project.delete", type: "project", id: projectId, label });
    return undefined;
  });
}

export async function updateClient(clientId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = newClient.parse(Object.fromEntries(formData));
    if (input.kind === "company") {
      const [{ n }] = await db.select({ n: count() }).from(schema.clientCompanies).where(eq(schema.clientCompanies.clientId, clientId));
      if (n > 0) throw new Error("This client still lists companies. Remove them before making it a single company.");
    }
    const before = await db.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
    const next = {
      name: input.name,
      kind: input.kind,
      contactName: input.contactName ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      notes: input.notes ?? null,
      hubstaffProjectId: input.hubstaffProjectId ?? null,
    };
    await db.update(schema.clients).set(next).where(eq(schema.clients.id, clientId));
    if (before) {
      await logActivity({ action: "client.update", type: "client", id: clientId, label: input.name, changes: diff(before, next, ["notes"]) });
    }
    return undefined;
  });
}

/** Deletes a client that has no tasks, with its (empty) projects. A lead that became it returns to the pipeline. */
export async function deleteClient(clientId: number): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    const rows = await db
      .select({ deletedAt: schema.tasks.deletedAt })
      .from(schema.tasks)
      .where(eq(schema.tasks.clientId, clientId));
    const live = rows.filter((r) => !r.deletedAt).length;
    if (live > 0) {
      throw new Error(`This client still has ${live} ${live === 1 ? "task" : "tasks"}. Delete or move them first.`);
    }
    if (rows.length > 0) {
      throw new Error(
        `This client has ${rows.length} deleted ${rows.length === 1 ? "task" : "tasks"}, which are kept so their tracked hours stay in reports. The client can't be removed while they exist.`,
      );
    }
    const label = await labelOf("client", clientId);
    await db.transaction(async (tx) => {
      // A lead that became this client goes back to the pipeline.
      await tx
        .update(schema.leads)
        .set({ clientId: null, convertedAt: null, status: "proposal" })
        .where(eq(schema.leads.clientId, clientId));
      await tx.delete(schema.projects).where(eq(schema.projects.clientId, clientId));
      await tx.delete(schema.clientCompanies).where(eq(schema.clientCompanies.clientId, clientId));
      await tx.delete(schema.clients).where(eq(schema.clients.id, clientId));
    });
    await logActivity({ action: "client.delete", type: "client", id: clientId, label });
    return undefined;
  });
}

const companyFields = z.object({ name: z.string().trim().min(1, "Name is required").max(120), notes: optionalText });

/** Adds a company to a group client. */
export async function createCompany(clientId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = companyFields.parse(Object.fromEntries(formData));
    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
    if (!client) throw new Error("Client not found");
    if (client.kind !== "group") throw new Error("Make this client a group of companies first.");
    const clash = await db.query.clientCompanies.findFirst({
      where: and(eq(schema.clientCompanies.clientId, clientId), sql`lower(${schema.clientCompanies.name}) = lower(${input.name})`),
    });
    if (clash) throw new Error("This group already has a company with that name.");
    const [company] = await db.insert(schema.clientCompanies).values({ clientId, ...input }).returning({ id: schema.clientCompanies.id });
    await logActivity({ action: "company.create", type: "company", id: company.id, label: `${input.name} (${client.name})` });
    return undefined;
  });
}

export async function updateCompany(companyId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const input = companyFields.parse(Object.fromEntries(formData));
    const company = await db.query.clientCompanies.findFirst({ where: eq(schema.clientCompanies.id, companyId) });
    if (!company) throw new Error("Company not found");
    const clash = await db.query.clientCompanies.findFirst({
      where: and(
        eq(schema.clientCompanies.clientId, company.clientId),
        sql`lower(${schema.clientCompanies.name}) = lower(${input.name})`,
        ne(schema.clientCompanies.id, companyId),
      ),
    });
    if (clash) throw new Error("This group already has a company with that name.");
    await db
      .update(schema.clientCompanies)
      .set({ name: input.name, notes: input.notes ?? null })
      .where(eq(schema.clientCompanies.id, companyId));
    await logActivity({
      action: "company.update",
      type: "company",
      id: companyId,
      label: input.name,
      changes: diff(company, { name: input.name, notes: input.notes ?? null }, ["notes"]),
    });
    return undefined;
  });
}

export async function deleteCompany(companyId: number): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    const label = await labelOf("company", companyId);
    await db.delete(schema.clientCompanies).where(eq(schema.clientCompanies.id, companyId));
    await logActivity({ action: "company.delete", type: "company", id: companyId, label });
    return undefined;
  });
}

/** Whole currency units. Accepts "1,500", "$1 500" or "1500.40"; empty means not set. */
const money = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const cleaned = v.replace(/[\s,$€£]/g, "");
    return cleaned === "" ? undefined : Number(cleaned);
  },
  z
    .number({ error: "Expected monthly value must be a number" })
    .min(0, "Expected monthly value can't be negative")
    .transform(Math.round)
    .optional(),
);

const leadFields = {
  name: z.string().trim().min(1, "Name is required"),
  contactName: optionalText,
  email: z.email().optional().or(z.literal("").transform(() => undefined)),
  phone: optionalText,
  source: optionalText,
  notes: optionalText,
  ownerId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  expectedMonthlyValue: money,
};
const newLead = z.object(leadFields);
const editLead = z.object({
  ...leadFields,
  status: z.enum(["new", "contacted", "meeting", "proposal", "lost"]),
  lostReason: optionalText,
});

export async function createLead(_prev: unknown, formData: FormData): Promise<Result<{ id: number }>> {
  return run(async () => {
    await requireRole("super_admin");
    const input = newLead.parse(Object.fromEntries(formData));
    const [lead] = await db.insert(schema.leads).values(input).returning({ id: schema.leads.id });
    await logActivity({ action: "lead.create", type: "lead", id: lead.id, label: input.name });
    return lead;
  });
}

/** Saves the lead's details. Optional fields that were cleared are set back to empty. */
export async function updateLead(leadId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
    if (!lead) throw new Error("Lead not found");
    const input = editLead.parse(Object.fromEntries(formData));
    const next = {
      name: input.name,
      contactName: input.contactName ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      source: input.source ?? null,
      notes: input.notes ?? null,
      ownerId: input.ownerId ?? null,
      expectedMonthlyValue: input.expectedMonthlyValue ?? null,
      // A converted lead stays "won".
      ...(lead.clientId ? {} : { status: input.status, lostReason: input.status === "lost" ? (input.lostReason ?? null) : null }),
    };
    await db.update(schema.leads).set(next).where(eq(schema.leads.id, leadId));
    await logActivity({ action: "lead.update", type: "lead", id: leadId, label: input.name, changes: diff(lead, next, ["notes"]) });
    return undefined;
  });
}

export async function setLeadStatus(leadId: number, status: "new" | "contacted" | "meeting" | "proposal" | "lost") {
  return run(async () => {
    await requireRole("super_admin");
    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
    if (!lead) throw new Error("Lead not found");
    if (lead.clientId) throw new Error("This lead is already a client.");
    await db
      .update(schema.leads)
      .set({ status, ...(status === "lost" ? {} : { lostReason: null }) })
      .where(eq(schema.leads.id, leadId));
    await logActivity({ action: "lead.update", type: "lead", id: leadId, label: lead.name, changes: diff(lead, { status }) });
    return undefined;
  });
}

/** Turns a lead into a client (copying its details) and marks the lead won. */
export async function convertLead(leadId: number): Promise<Result<{ clientId: number }>> {
  return run(async () => {
    await requireRole("super_admin");
    return db.transaction(async (tx) => {
      const lead = await tx.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
      if (!lead) throw new Error("Lead not found");
      if (lead.clientId) return { clientId: lead.clientId };
      const [client] = await tx
        .insert(schema.clients)
        .values({
          name: lead.name,
          contactName: lead.contactName,
          email: lead.email,
          phone: lead.phone,
          notes: lead.notes,
        })
        .returning({ id: schema.clients.id });
      await tx
        .update(schema.leads)
        .set({ status: "won", clientId: client.id, convertedAt: new Date(), lostReason: null })
        .where(eq(schema.leads.id, leadId));
      await logActivity({ action: "lead.convert", type: "lead", id: leadId, label: lead.name });
      return { clientId: client.id };
    });
  });
}

/** Deletes a lead that was never converted. Converted leads are kept as history. */
export async function deleteLead(leadId: number) {
  return run(async () => {
    await requireRole("super_admin");
    const lead = await db.query.leads.findFirst({ where: eq(schema.leads.id, leadId) });
    if (lead?.clientId) throw new Error("This lead became a client, so it is kept as history.");
    await db.delete(schema.leads).where(eq(schema.leads.id, leadId));
    if (lead) await logActivity({ action: "lead.delete", type: "lead", id: leadId, label: lead.name });
    return undefined;
  });
}

export async function startTask(taskId: number) {
  return run(async () => {
    await requireTask(taskId, "view");
    const user = await requireCurrentUser();
    return startSession(taskId, user.id);
  });
}

export async function finishTask(): Promise<Result<{ sync: SyncResult | null; syncError?: string }>> {
  return run(async () => {
    const user = await requireCurrentUser();
    await finishSession(user.id);
    // Pull right away so the report shows the time; Hubstaff can lag up to ~20
    // min, and later syncs pick up the rest.
    try {
      return { sync: await syncHubstaff() };
    } catch (e) {
      return { sync: null, syncError: e instanceof Error ? e.message : String(e) };
    }
  });
}

const clearReview = { reviewerId: null, submittedAt: null, reviewResult: null, reviewNote: null, reviewedAt: null } as const;

/**
 * "done" finishes the task (its checklist is left as the person ticked it), and if the team has a leader (who
 * isn't the person finishing) it goes to that leader for review instead of straight to Done. "todo" reopens it.
 */
export async function setTaskStatus(taskId: number, status: "todo" | "in_progress" | "done") {
  return run(async () => {
    const { auth, task } = await requireTask(taskId, "view");
    if (status !== "done") {
      await db.update(schema.tasks).set({ status, doneAt: null, ...clearReview }).where(eq(schema.tasks.id, taskId));
      return { nextTaskId: null, nextDueDate: null, inReview: false };
    }
    const reviewerId = await reviewerFor(task);
    const inReview = reviewerId !== null && reviewerId !== auth.user.id;
    const now = new Date();
    await db
      .update(schema.tasks)
      .set(
        inReview
          ? { status: "review", doneAt: null, ...clearReview, reviewerId, submittedAt: now }
          : { status: "done", doneAt: now, ...clearReview },
      )
      .where(eq(schema.tasks.id, taskId));
    await topUpSeries(task.seriesId);
    return { nextTaskId: null, nextDueDate: null, inReview };
  });
}

/** The reviewer (team leader or super admin) of a task that is waiting for review. */
async function requireReviewer(taskId: number) {
  const auth = await requireAuth();
  const task = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, taskId) });
  if (!task) throw new Error("Task not found");
  if (task.status !== "review") throw new Error("This task isn't waiting for review.");
  if (!canReviewTask(auth, task)) throw new Error("Only the team lead of the person who has this task can review it.");
  return { auth, task };
}

export async function approveTask(taskId: number, note?: string) {
  return run(async () => {
    const { auth, task } = await requireReviewer(taskId);
    const now = new Date();
    await db
      .update(schema.tasks)
      .set({ status: "done", doneAt: now, reviewResult: "approved", reviewedAt: now, reviewNote: note?.trim() || null })
      .where(eq(schema.tasks.id, taskId));
    await db.insert(schema.taskReviews).values({
      taskId,
      reviewerId: auth.user.id,
      result: "approved",
      note: note?.trim() || null,
      createdAt: now,
    });
    await topUpSeries(task.seriesId);
    return undefined;
  });
}

/** Sends the task back to its assignee as "Returned" with the reason. */
export async function rejectTask(taskId: number, reason: string) {
  return run(async () => {
    const { auth } = await requireReviewer(taskId);
    const why = z.string().trim().min(1, "Write why you are returning it").max(2000).parse(reason);
    const now = new Date();
    await db
      .update(schema.tasks)
      .set({ status: "todo", doneAt: null, reviewResult: "rejected", reviewedAt: now, reviewNote: why })
      .where(eq(schema.tasks.id, taskId));
    await db.insert(schema.taskReviews).values({
      taskId,
      reviewerId: auth.user.id,
      result: "rejected",
      note: why,
      createdAt: now,
    });
    return undefined;
  });
}

/** A copy that is waiting for its start date is brought into the open lists now; the next period is made after it. */
export async function showTaskNow(taskId: number) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    await db.update(schema.tasks).set({ startDate: null }).where(eq(schema.tasks.id, taskId));
    await topUpSeries(task.seriesId);
    return undefined;
  });
}

// ---- Checklists and templates

/** Ticking is for anyone who can see the task; changing the list itself is for managers. */
async function itemTask(itemId: number, access: "view" | "manage") {
  const item = await db.query.taskChecklistItems.findFirst({ where: eq(schema.taskChecklistItems.id, itemId) });
  if (!item) throw new Error("Checklist item not found");
  await requireTask(item.taskId, access);
  return item;
}

export async function toggleChecklistItem(itemId: number, done: boolean) {
  return run(async () => {
    await itemTask(itemId, "view");
    await db
      .update(schema.taskChecklistItems)
      .set({ doneAt: done ? new Date() : null })
      .where(eq(schema.taskChecklistItems.id, itemId));
    return undefined;
  });
}

/**
 * The copies of a recurring task that come after this one and are not finished: they share its checklist.
 * Membership in the series is what counts, not the repeat flag (a copy may no longer repeat).
 */
async function laterCopies(task: schema.Task) {
  if (!task.seriesId) return [];
  const rows = await db
    .select()
    .from(schema.tasks)
    .where(and(eq(schema.tasks.seriesId, task.seriesId), isNull(schema.tasks.deletedAt), ne(schema.tasks.status, "done")));
  return rows.filter((t) =>
    t.id !== task.id && (task.dueDate && t.dueDate ? t.dueDate > task.dueDate : t.id > task.id),
  );
}

/** Adds an item. On a recurring task it is added to every later copy too, so the next ones have it. */
export async function addChecklistItem(taskId: number, text: string) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    const clean = z.string().trim().min(1, "Write the item").max(300).parse(text);
    for (const t of [task, ...(await laterCopies(task))]) {
      const [{ n }] = await db
        .select({ n: count() })
        .from(schema.taskChecklistItems)
        .where(eq(schema.taskChecklistItems.taskId, t.id));
      await db.insert(schema.taskChecklistItems).values({ taskId: t.id, text: clean, position: n });
    }
    return undefined;
  });
}

/** Removes an item. On a recurring task the same item is removed from every later copy too. */
export async function removeChecklistItem(itemId: number) {
  return run(async () => {
    const item = await itemTask(itemId, "manage");
    const task = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, item.taskId) });
    const later = task ? await laterCopies(task) : [];
    if (later.length) {
      await db
        .delete(schema.taskChecklistItems)
        .where(and(inArray(schema.taskChecklistItems.taskId, later.map((t) => t.id)), eq(schema.taskChecklistItems.text, item.text)));
    }
    await db.delete(schema.taskChecklistItems).where(eq(schema.taskChecklistItems.id, itemId));
    return undefined;
  });
}

/**
 * Gives a task to someone else (or to nobody). Team leaders can hand it to people in their team and the teams under
 * it. Whoever had it stops their running timer on it, and the Hubstaff task follows the new person.
 */
export async function assignTask(taskId: number, userId: number | null): Promise<Result<{ name: string | null; hubstaffError?: string }>> {
  return run(async () => {
    const { auth, task } = await requireTask(taskId, "manage");
    if (task.deletedAt) throw new Error("This task was deleted. Restore it first.");
    if (task.status === "done") throw new Error("This task is done. Reopen it to give it to someone else.");
    const person = userId ? await db.query.users.findFirst({ where: eq(schema.users.id, userId) }) : null;
    if (userId && !person) throw new Error("That person doesn't exist.");
    if (auth.role === "leader" && person && !(person.teamId !== null && auth.ledTeamIds.includes(person.teamId))) {
      throw new Error("You can only give tasks to people in your team.");
    }
    if (person?.id === task.assigneeId) return { name: person.name };
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.workSessions)
        .set({ endedAt: now, endReason: "switched" })
        .where(and(eq(schema.workSessions.taskId, taskId), isNull(schema.workSessions.endedAt)));
      await tx
        .update(schema.tasks)
        .set({ assigneeId: person?.id ?? null, teamId: person ? (person.teamId ?? task.teamId) : task.teamId })
        .where(eq(schema.tasks.id, taskId));
    });
    await logActivity({
      action: "task.update",
      type: "task",
      id: taskId,
      label: task.title,
      changes: diff(task, { assigneeId: person?.id ?? null }),
    });
    let hubstaffError: string | undefined;
    if (task.hubstaffTaskId && person?.hubstaffUserId) {
      try {
        await hubstaff().assignTask(task.hubstaffTaskId, person.hubstaffUserId);
      } catch (e) {
        hubstaffError = e instanceof Error ? e.message : String(e);
      }
    }
    return { name: person?.name ?? null, ...(hubstaffError ? { hubstaffError } : {}) };
  });
}

export async function setTaskInstructions(taskId: number, text: string) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    // On a recurring task the instructions also go to every later copy that is not finished.
    const ids = [task.id, ...(await laterCopies(task)).map((t) => t.id)];
    await db
      .update(schema.tasks)
      .set({ description: text.trim().slice(0, 5000) || null })
      .where(inArray(schema.tasks.id, ids));
    return undefined;
  });
}

/** Copies a template's instructions (when the task has none) and checklist into the task. */
export async function applyTemplate(taskId: number, templateId: number) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    const template = await db.query.checklistTemplates.findFirst({ where: eq(schema.checklistTemplates.id, templateId) });
    if (!template) throw new Error("Template not found");
    const items = await db
      .select()
      .from(schema.checklistTemplateItems)
      .where(eq(schema.checklistTemplateItems.templateId, templateId))
      .orderBy(asc(schema.checklistTemplateItems.position));
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.taskChecklistItems)
      .where(eq(schema.taskChecklistItems.taskId, taskId));
    await db.transaction(async (tx) => {
      await tx
        .update(schema.tasks)
        .set({ templateId, description: task.description?.trim() ? task.description : template.description })
        .where(eq(schema.tasks.id, taskId));
      if (items.length) {
        await tx.insert(schema.taskChecklistItems).values(items.map((i, k) => ({ taskId, text: i.text, position: n + k })));
      }
    });
    return undefined;
  });
}

const templateInput = z.object({
  name: z.string().trim().min(1, "Give the template a name").max(120),
  description: z
    .string()
    .trim()
    .max(5000)
    .optional()
    .transform((v) => v || null),
  items: z.string().max(5000).optional(),
});

async function saveTemplate(id: number | null, formData: FormData) {
  await requireRole("super_admin", "leader");
  const input = templateInput.parse(Object.fromEntries(formData));
  const lines = checklistLines(input.items);
  try {
    await db.transaction(async (tx) => {
      let templateId = id;
      if (id) {
        await tx
          .update(schema.checklistTemplates)
          .set({ name: input.name, description: input.description })
          .where(eq(schema.checklistTemplates.id, id));
        await tx.delete(schema.checklistTemplateItems).where(eq(schema.checklistTemplateItems.templateId, id));
      } else {
        const [t] = await tx
          .insert(schema.checklistTemplates)
          .values({ name: input.name, description: input.description })
          .returning({ id: schema.checklistTemplates.id });
        templateId = t.id;
      }
      if (lines.length) {
        await tx
          .insert(schema.checklistTemplateItems)
          .values(lines.map((text, position) => ({ templateId: templateId!, position, text })));
      }
    });
  } catch (e) {
    if (String(e instanceof Error ? (e.cause ?? e) : e).includes("checklist_templates_name_unique")) {
      throw new Error(`A template called "${input.name}" already exists.`);
    }
    throw e;
  }
}

export async function createTemplate(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await saveTemplate(null, formData);
    return undefined;
  });
}

export async function updateTemplate(id: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await saveTemplate(id, formData);
    return undefined;
  });
}

/** Tasks that already copied the template keep their own copy. */
export async function deleteTemplate(id: number): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin", "leader");
    await db.delete(schema.checklistTemplates).where(eq(schema.checklistTemplates.id, id));
    return undefined;
  });
}

/** Edits a task. If its name, client, due date or repeat changed, the Hubstaff task is renamed to match. */
export async function updateTask(
  taskId: number,
  _prev: unknown,
  formData: FormData,
): Promise<Result<{ hubstaffError?: string }>> {
  return run(async () => {
    const { auth, task } = await requireTask(taskId, "manage");
    if (task.deletedAt) throw new Error("This task was deleted. Restore it first.");
    const parsed = newTask
      .omit({ checklist: true, description: true, templateId: true })
      .parse(Object.fromEntries(formData));
    const { projectId, projectName, projectKind, ...input } = parsed;
    // One copy of a repeating task can't change what defines the series: title, client, project and how it repeats.
    // Editing the recurring task itself (from its own menu) may change all of them.
    const editSeries = formData.get("editSeries") === "1";
    const inSeries = !editSeries && (!!task.seriesId || !!task.repeat);
    // Not even the recurring task itself can switch between one-time, weekly and monthly.
    if (editSeries) input.repeat = task.repeat ?? undefined;
    if (inSeries) {
      input.title = task.title;
      input.clientId = task.clientId!;
      input.repeat = task.repeat ?? undefined;
      input.repeatShow = task.repeatShow ?? undefined;
      input.repeatLeadDays = task.repeatLeadDays ?? undefined;
    }
    // Leaving the project blank keeps the current one while the client is the same.
    const keep = inSeries || (!projectId && !projectName && task.projectId && task.clientId === input.clientId);
    const project = keep ? { id: task.projectId! } : await pickProject(input.clientId, projectId, projectName, projectKind, input.title);
    const picked = input.assigneeId
      ? await db.query.users.findFirst({ where: eq(schema.users.id, input.assigneeId) })
      : null;
    if (auth.role === "leader" && picked && !(picked.teamId !== null && auth.ledTeamIds.includes(picked.teamId))) {
      throw new Error("You can only assign tasks to people in your team.");
    }
    const teamId = picked ? (picked.teamId ?? task.teamId) : task.teamId;
    if (input.repeat && !input.dueDate) throw new Error("A repeating task needs a due date");
    const repeatDay = input.repeat === "monthly" && input.dueDate ? Number(input.dueDate.slice(8, 10)) : null;
    const repeatShow = input.repeat ? (input.repeatShow ?? "days_before") : null;
    const repeatLeadDays = input.repeat && repeatShow === "days_before" ? (input.repeatLeadDays ?? defaultLeadDays(input.repeat)) : null;
    // A copy that is still waiting for its start date follows its due date when that changes.
    const today = localDay(new Date(), config.timeZone);
    const movedStart = task.startDate && input.dueDate && input.repeat && repeatShow ? showFrom(input.dueDate, repeatShow, repeatLeadDays, input.repeat) : null;
    const next = {
      title: input.title,
      clientId: input.clientId,
      projectId: project.id,
      assigneeId: input.assigneeId ?? null,
      dueDate: input.dueDate ?? null,
      repeat: input.repeat ?? null,
      repeatDay,
      repeatLeadDays,
      repeatShow,
      teamId,
    };
    await db
      .update(schema.tasks)
      .set({
        ...next,
        ...(input.repeat && !task.seriesId ? { seriesId: task.id } : {}),
        ...(task.startDate ? { startDate: movedStart && movedStart > today ? movedStart : null } : {}),
      })
      .where(eq(schema.tasks.id, taskId));
    // The team and the monthly day follow from the assignee and due date, so they aren't listed separately.
    const changes = diff(task, next);
    delete changes.teamId;
    delete changes.repeatDay;
    await logActivity({ action: editSeries ? "task.update_series" : "task.update", type: "task", id: taskId, label: input.title, changes });

    // Editing the recurring task itself: title, client and project reach every copy, past and future (finished
    // ones too); assignee and the repeat settings reach the copies that are not finished. The due date is only
    // this copy's, and the copies made later follow from it.
    const others = editSeries
      ? await db
          .select()
          .from(schema.tasks)
          .where(and(eq(schema.tasks.seriesId, task.seriesId ?? task.id), isNull(schema.tasks.deletedAt), ne(schema.tasks.id, taskId)))
      : [];
    for (const t of others) {
      const open = t.status !== "done";
      await db
        .update(schema.tasks)
        .set({
          title: input.title,
          clientId: input.clientId,
          projectId: project.id,
          ...(open ? { assigneeId: input.assigneeId ?? null, teamId } : {}),
          // A copy that carries the repeat settings follows them; its own due date decides the monthly day.
          ...(open && t.repeat
            ? {
                repeat: input.repeat ?? null,
                repeatDay: input.repeat === "monthly" && t.dueDate ? Number(t.dueDate.slice(8, 10)) : null,
                repeatShow,
                repeatLeadDays,
              }
            : {}),
        })
        .where(eq(schema.tasks.id, t.id));
    }

    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, input.clientId) });
    let hubstaffError: string | undefined;
    const rename = async (t: schema.Task, repeat: "weekly" | "monthly" | null, dueDate: string | null) => {
      if (!t.hubstaffTaskId) return;
      const summary = hubstaffSummary({ id: t.id, title: input.title, repeat, dueDate }, client?.name);
      const res = await renameInHubstaff(t.hubstaffTaskId, () => summary);
      hubstaffError ??= res.hubstaffError;
    };
    const changed =
      task.title !== input.title ||
      task.clientId !== input.clientId ||
      task.dueDate !== (input.dueDate ?? null) ||
      task.repeat !== (input.repeat ?? null);
    if (changed) await rename(task, input.repeat ?? null, input.dueDate ?? null);
    for (const t of others) {
      if (task.title !== input.title || task.clientId !== input.clientId) await rename(t, t.repeat ? (input.repeat ?? null) : null, t.dueDate);
    }
    return hubstaffError ? { hubstaffError } : {};
  });
}

/**
 * Stops a task from repeating. If the next copy was already made and hasn't started yet, it is removed
 * (soft-deleted) so it doesn't show up later.
 */
export async function stopRepeating(taskId: number) {
  return run(async () => {
    const { task } = await requireTask(taskId, "manage");
    const today = localDay(new Date(), config.timeZone);
    const waiting = task.startDate && task.startDate > today && task.status === "todo" && task.repeatedFromId;
    await db.transaction(async (tx) => {
      await tx.update(schema.tasks).set({ repeat: null, repeatDay: null }).where(eq(schema.tasks.id, taskId));
      if (waiting) {
        await tx.update(schema.tasks).set({ deletedAt: new Date() }).where(eq(schema.tasks.id, taskId));
        await tx.update(schema.tasks).set({ repeat: null, repeatDay: null }).where(eq(schema.tasks.id, task.repeatedFromId!));
      }
    });
    await logActivity({ action: "task.stop_repeating", type: "task", id: taskId, label: task.title });
    return undefined;
  });
}

/**
 * Deletes a whole recurring task: every copy (soft delete, like deleteTask) and stops it repeating, so no new
 * copy appears. Running sessions on any copy are ended. Their hours are left out of the reports.
 */
export async function deleteSeries(seriesId: number): Promise<Result<{ deleted: number; hubstaffError?: string }>> {
  return run(async () => {
    const auth = await requireAuth();
    const copies = await db
      .select()
      .from(schema.tasks)
      .where(and(eq(schema.tasks.seriesId, seriesId), isNull(schema.tasks.deletedAt)));
    if (!copies.length) throw new Error("Task not found");
    if (!copies.every((t) => canManageTask(auth, t))) throw new Error("You don't have permission to do that.");
    const ids = copies.map((t) => t.id);
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(schema.workSessions)
        .set({ endedAt: now, endReason: "finished" })
        .where(and(inArray(schema.workSessions.taskId, ids), isNull(schema.workSessions.endedAt)));
      await tx
        .update(schema.tasks)
        .set({ deletedAt: now, repeat: null, repeatDay: null })
        .where(inArray(schema.tasks.id, ids));
    });
    await logActivity({
      action: "task.delete_series",
      type: "task",
      id: seriesId,
      label: `${copies[0].title} (${ids.length} ${ids.length === 1 ? "copy" : "copies"})`,
    });
    let hubstaffError: string | undefined;
    for (const t of copies) {
      const r = await renameInHubstaff(t.hubstaffTaskId, markDeleted);
      if ("hubstaffError" in r) hubstaffError ??= r.hubstaffError;
    }
    return { deleted: ids.length, hubstaffError };
  });
}

/** Pulls older Hubstaff time for the range being reported, so reports can cover it. */
export async function loadHubstaffRange(from: string, to: string) {
  return run(async () => {
    await requireRole("super_admin", "leader");
    return backfillHubstaff(from, to);
  });
}

const member = z.object({
  name: z.string().trim().min(1),
  email: z.email(),
  hubstaffUserId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
});

export async function addMember(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    // The very first person added becomes super admin; after that only a super admin adds people.
    const first = (await db.select({ id: schema.users.id }).from(schema.users).limit(1)).length === 0;
    if (!first) await requireRole("super_admin");
    const [added] = await db
      .insert(schema.users)
      .values({ ...member.parse(Object.fromEntries(formData)), ...(first ? { role: "super_admin" as const } : {}) })
      .returning({ id: schema.users.id, name: schema.users.name, email: schema.users.email });
    await logActivity({ action: "user.add", type: "user", id: added.id, label: added.name, changes: { email: [null, added.email] } });
    return undefined;
  });
}

const newTeam = z.object({
  name: z.string().trim().min(1, "Team name is required"),
  leaderId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  // How many of the team may be off on the same day; empty for no limit.
  maxOff: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v) : null))
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 500), "The limit must be a whole number, at least 1"),
});

/** The leader is also made a member of the team (moving them out of any other team). */
async function assignLeader(tx: Pick<typeof db, "update">, teamId: number, leaderId: number | null) {
  await tx.update(schema.teams).set({ leaderId }).where(eq(schema.teams.id, teamId));
  if (leaderId) {
    await tx
      .update(schema.teams)
      .set({ leaderId: null })
      .where(and(eq(schema.teams.leaderId, leaderId), ne(schema.teams.id, teamId)));
    await tx.update(schema.users).set({ teamId }).where(eq(schema.users.id, leaderId));
  }
}

function memberIdsOf(formData: FormData): number[] {
  return [...new Set(formData.getAll("memberIds").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

/** Makes exactly these people the team's members (pulling them out of other teams); everyone else leaves it. */
async function setMembers(tx: Pick<typeof db, "update">, teamId: number, memberIds: number[], leaderId: number | null) {
  await tx.update(schema.users).set({ teamId: null }).where(
    memberIds.length ? and(eq(schema.users.teamId, teamId), notInArray(schema.users.id, memberIds)) : eq(schema.users.teamId, teamId),
  );
  if (memberIds.length) {
    await tx.update(schema.users).set({ teamId }).where(inArray(schema.users.id, memberIds));
    // Someone who led another team stops leading it once they move.
    await tx
      .update(schema.teams)
      .set({ leaderId: null })
      .where(and(inArray(schema.teams.leaderId, memberIds), ne(schema.teams.id, teamId)));
  }
  // The leader is always a member; a leader who was removed stops leading.
  const leaderStays = leaderId !== null && memberIds.includes(leaderId);
  await tx.update(schema.teams).set({ leaderId: leaderStays ? leaderId : null }).where(eq(schema.teams.id, teamId));
}

function teamNameError(e: unknown, name: string): never {
  if (String(e instanceof Error ? (e.cause ?? e) : e).includes("teams_name_unique")) {
    throw new Error(`A team called "${name}" already exists.`);
  }
  throw e;
}

export async function createTeam(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    const input = newTeam.parse(Object.fromEntries(formData));
    const leaderId = input.leaderId ?? null;
    const memberIds = [...new Set([...memberIdsOf(formData), ...(leaderId ? [leaderId] : [])])];
    let created: number | null = null;
    try {
      await db.transaction(async (tx) => {
        const [team] = await tx.insert(schema.teams).values({ name: input.name, maxOff: input.maxOff }).returning({ id: schema.teams.id });
        await setMembers(tx, team.id, memberIds, leaderId);
        created = team.id;
      });
    } catch (e) {
      teamNameError(e, input.name);
    }
    await logActivity({ action: "team.create", type: "team", id: created, label: input.name, changes: { leaderId: [null, leaderId] } });
    return undefined;
  });
}

/** Renames a team and sets its leader and its members in one go. */
export async function updateTeam(teamId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    const input = newTeam.parse(Object.fromEntries(formData));
    const leaderId = input.leaderId ?? null;
    const memberIds = [...new Set([...memberIdsOf(formData), ...(leaderId ? [leaderId] : [])])];
    const before = await db.query.teams.findFirst({ where: eq(schema.teams.id, teamId) });
    const membersBefore = (await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.teamId, teamId))).map((u) => u.id);
    try {
      await db.transaction(async (tx) => {
        await tx.update(schema.teams).set({ name: input.name, maxOff: input.maxOff }).where(eq(schema.teams.id, teamId));
        await setMembers(tx, teamId, memberIds, leaderId);
      });
    } catch (e) {
      teamNameError(e, input.name);
    }
    if (before) {
      const changes = diff(before, { name: input.name, maxOff: input.maxOff, leaderId: memberIds.includes(leaderId ?? -1) ? leaderId : null });
      const joined = memberIds.filter((id) => !membersBefore.includes(id));
      const left = membersBefore.filter((id) => !memberIds.includes(id));
      if (joined.length) changes.joined = [null, joined];
      if (left.length) changes.left = [left, null];
      await logActivity({ action: "team.update", type: "team", id: teamId, label: input.name, changes });
    }
    return undefined;
  });
}

/** Sets the team whose leader reviews this team's leader's own tasks. */
export async function setParentTeam(teamId: number, parentTeamId: number | null) {
  return run(async () => {
    await requireRole("super_admin");
    // Walk up from the chosen team: a team may not end up reporting to itself, directly or through others.
    for (let id = parentTeamId, hops = 0; id !== null && hops < 50; hops++) {
      if (id === teamId) throw new Error("A team can't report to itself or to a team below it.");
      id = (await db.query.teams.findFirst({ where: eq(schema.teams.id, id), columns: { parentTeamId: true } }))?.parentTeamId ?? null;
    }
    const before = await db.query.teams.findFirst({ where: eq(schema.teams.id, teamId) });
    await db.update(schema.teams).set({ parentTeamId }).where(eq(schema.teams.id, teamId));
    if (before) await logActivity({ action: "team.update", type: "team", id: teamId, label: before.name, changes: diff(before, { parentTeamId }) });
    return undefined;
  });
}

export async function setTeamLeader(teamId: number, leaderId: number | null) {
  return run(async () => {
    await requireRole("super_admin");
    const before = await db.query.teams.findFirst({ where: eq(schema.teams.id, teamId) });
    await db.transaction((tx) => assignLeader(tx, teamId, leaderId));
    if (before) await logActivity({ action: "team.update", type: "team", id: teamId, label: before.name, changes: diff(before, { leaderId }) });
    return undefined;
  });
}

/** Moves a person into a team, or out of any team with null. A leader who moves out stops leading. */
export async function setUserTeam(userId: number, teamId: number | null) {
  return run(async () => {
    await requireRole("super_admin");
    const before = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ teamId }).where(eq(schema.users.id, userId));
      const leads = and(eq(schema.teams.leaderId, userId), teamId ? ne(schema.teams.id, teamId) : undefined);
      await tx.update(schema.teams).set({ leaderId: null }).where(leads);
    });
    if (before) await logActivity({ action: "user.update", type: "user", id: userId, label: before.name, changes: diff(before, { teamId }) });
    return undefined;
  });
}

/**
 * Deletes the team itself. Everything that pointed at it stays and lets go of it: members become "no team", its tasks
 * keep going without an owning team, and teams that reported to it no longer report anywhere. Its events go with it.
 */
export async function deleteTeam(teamId: number) {
  return run(async () => {
    await requireRole("super_admin");
    const label = await labelOf("team", teamId);
    await db.transaction(async (tx) => {
      await tx.update(schema.users).set({ teamId: null }).where(eq(schema.users.teamId, teamId));
      await tx.update(schema.tasks).set({ teamId: null }).where(eq(schema.tasks.teamId, teamId));
      await tx.update(schema.teams).set({ parentTeamId: null }).where(eq(schema.teams.parentTeamId, teamId));
      await tx.update(schema.teams).set({ leaderId: null }).where(eq(schema.teams.id, teamId));
      await tx.delete(schema.teams).where(eq(schema.teams.id, teamId));
    });
    await logActivity({ action: "team.delete", type: "team", id: teamId, label });
    return undefined;
  });
}

const levels = z
  .object({
    approachingHours: z.coerce.number({ error: "Approaching must be a number of hours" }).int().min(1).max(24 * 90),
    criticalHours: z.coerce.number({ error: "Critical must be a number of hours" }).int().min(1).max(24 * 90),
  })
  .refine((v) => v.criticalHours < v.approachingHours, {
    message: "Critical must be fewer hours than Approaching",
  });

/** The super admin sets when any task turns Approaching and Critical, for everyone. */
export async function setUrgencyLevels(_prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    await requireRole("super_admin");
    const input = levels.parse(Object.fromEntries(formData));
    const stored = new Map(
      (await db.select().from(schema.appState).where(inArray(schema.appState.key, [CRITICAL_KEY, APPROACHING_KEY]))).map((r) => [r.key, Number(r.value)]),
    );
    await logActivity({
      action: "settings.urgency",
      type: "settings",
      label: "Urgency levels",
      changes: diff(
        { approachingHours: stored.get(APPROACHING_KEY) ?? null, criticalHours: stored.get(CRITICAL_KEY) ?? null },
        { approachingHours: input.approachingHours, criticalHours: input.criticalHours },
      ),
    });
    for (const [key, value] of [
      [CRITICAL_KEY, input.criticalHours],
      [APPROACHING_KEY, input.approachingHours],
    ] as const) {
      await db
        .insert(schema.appState)
        .values({ key, value: String(value) })
        .onConflictDoUpdate({ target: schema.appState.key, set: { value: String(value), updatedAt: new Date() } });
    }
    return undefined;
  });
}

/** Empty or missing → null, so a cleared field is cleared in the database. */
const nullableText = z
  .string()
  .trim()
  .optional()
  .transform((v) => v || null);

const optionalDay = (message: string) => nullableText.refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), message);

/** What a team lead may change about the people in the teams they lead. */
const editedDetails = z.object({
  name: z.string().trim().min(1, "Name is required"),
  jobTitle: nullableText,
  startedOn: optionalDay("Pick a valid start date"),
  // Missing when the field isn't shown (a team lead's own days are set above them).
  annualLeaveDays: z.coerce
    .number({ error: "Vacation days must be a number" })
    .min(0, "Vacation days can't be below 0")
    .max(365, "That is more vacation days than a year has")
    .refine((n) => Number.isInteger(n * 2), "Use whole or half days")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  phone: nullableText,
  birthDate: optionalDay("Pick a valid birthday"),
  address: nullableText,
});

/** A super admin also changes the sign-in email, the team, the role and the Hubstaff id. */
const editedUser = editedDetails.extend({
  hubstaffUserId: z.coerce
    .number({ error: "The Hubstaff user id must be a number" })
    .int()
    .positive("The Hubstaff user id must be a number")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  email: z.email("Enter a valid email address"),
  teamId: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  role: z.enum(["super_admin", "member"]),
});

/**
 * Edits a person in one go. A super admin changes everything: name, sign-in email, team, role, Hubstaff id, job title,
 * start date, vacation days a year, phone, birthday and address; moving someone out of the team they lead makes them
 * stop leading it, and the last super admin stays super admin. A team lead changes the same details of the people in
 * the teams they lead, except the email, team, role and Hubstaff id, and not their own vacation days.
 */
export async function updateUser(userId: number, _prev: unknown, formData: FormData): Promise<Result> {
  return run(async () => {
    const auth = await requireRole("super_admin", "leader");
    const fields = Object.fromEntries(formData);
    try {
      if (auth.role !== "super_admin") {
        const person = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
        if (!person || person.teamId === null || !auth.ledTeamIds.includes(person.teamId)) {
          throw new Error("You can only edit people in the teams you lead.");
        }
        const input = editedDetails.parse(fields);
        // A team lead's own vacation days are set by the lead above them or a super admin.
        const ownDays = userId === auth.user.id;
        const next = {
          name: input.name,
          jobTitle: input.jobTitle,
          startedOn: input.startedOn,
          phone: input.phone,
          birthDate: input.birthDate,
          address: input.address,
          ...(input.annualLeaveDays !== undefined && !ownDays ? { annualLeaveDays: input.annualLeaveDays } : {}),
        };
        await db.update(schema.users).set(next).where(eq(schema.users.id, userId));
        await logActivity({ action: "user.update", type: "user", id: userId, label: input.name, changes: diff(person, next, ["phone", "birthDate", "address"]) });
        return undefined;
      }
      const input = editedUser.parse(fields);
      const teamId = input.teamId ?? null;
      if (input.role === "member") {
        const admins = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "super_admin"));
        if (admins.length <= 1 && admins[0]?.id === userId) throw new Error("There must be at least one super admin.");
      }
      const before = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
      const next = {
        name: input.name,
        email: input.email,
        teamId,
        role: input.role,
        hubstaffUserId: input.hubstaffUserId ?? null,
        jobTitle: input.jobTitle,
        startedOn: input.startedOn,
        phone: input.phone,
        birthDate: input.birthDate,
        address: input.address,
        ...(input.annualLeaveDays !== undefined ? { annualLeaveDays: input.annualLeaveDays } : {}),
      };
      await db.transaction(async (tx) => {
        await tx.update(schema.users).set(next).where(eq(schema.users.id, userId));
        const leads = and(eq(schema.teams.leaderId, userId), teamId ? ne(schema.teams.id, teamId) : undefined);
        await tx.update(schema.teams).set({ leaderId: null }).where(leads);
      });
      if (before) {
        await logActivity({ action: "user.update", type: "user", id: userId, label: input.name, changes: diff(before, next, ["phone", "birthDate", "address"]) });
      }
    } catch (e) {
      const cause = String(e instanceof Error ? (e.cause ?? e) : e);
      if (cause.includes("users_email_unique")) throw new Error("Someone else already signs in with this email.");
      if (cause.includes("users_hubstaff_user_id_unique")) throw new Error("This Hubstaff user id already belongs to someone else.");
      throw e;
    }
    return undefined;
  });
}


// ---- Moving tracked hours between tasks

const SLOT_MS = 10 * 60 * 1000;

/**
 * Moves the hours of one finished session to another task of the same person: the session itself and the
 * Hubstaff slots it covers. A person can do this for their own time; a leader or the super admin for their team's.
 * The slots are marked as moved, so the next Hubstaff sync does not put them back.
 */
export async function moveSessionTime(sessionId: number, toTaskId: number) {
  return run(async () => {
    const auth = await requireAuth();
    const session = await db.query.workSessions.findFirst({ where: eq(schema.workSessions.id, sessionId) });
    if (!session) throw new Error("Session not found");
    const from = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, session.taskId) });
    if (!from) throw new Error("Task not found");
    if (session.userId !== auth.user.id && !canManageTask(auth, from)) {
      throw new Error("You can only move your own hours.");
    }
    const ended = session.endedAt;
    if (!ended) throw new Error("Stop this session first, then move its hours.");
    if (toTaskId === session.taskId) throw new Error("Pick a different task.");
    const to = await db.query.tasks.findFirst({ where: eq(schema.tasks.id, toTaskId) });
    if (!to || to.deletedAt) throw new Error("That task doesn't exist.");
    if (to.assigneeId !== session.userId) throw new Error("Hours can only move to another task of the same person.");

    const user = await db.query.users.findFirst({ where: eq(schema.users.id, session.userId) });
    await db.transaction(async (tx) => {
      if (user?.hubstaffUserId) {
        await tx
          .update(schema.hubstaffActivities)
          .set({ taskId: toTaskId, taskMoved: true })
          .where(
            and(
              eq(schema.hubstaffActivities.taskId, session.taskId),
              eq(schema.hubstaffActivities.hubstaffUserId, user.hubstaffUserId),
              sql`${schema.hubstaffActivities.startsAt} + make_interval(secs => ${SLOT_MS / 1000}) > ${session.startedAt.toISOString()}::timestamptz`,
              sql`${schema.hubstaffActivities.startsAt} < ${ended.toISOString()}::timestamptz`,
            ),
          );
      }
      await tx.update(schema.workSessions).set({ taskId: toTaskId }).where(eq(schema.workSessions.id, sessionId));
    });
    const minutes = Math.round((ended.getTime() - session.startedAt.getTime()) / 60000);
    await logActivity({
      action: "time.move",
      type: "task",
      id: toTaskId,
      label: to.title,
      changes: { taskId: [from.id, to.id], minutes: [null, minutes], userId: [null, session.userId] },
    });
    return { toTaskId };
  });
}
