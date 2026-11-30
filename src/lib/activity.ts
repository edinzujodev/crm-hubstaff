import { lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getAuth } from "@/lib/auth";

/** What a row is about. */
export type EntityType = "user" | "team" | "task" | "client" | "company" | "project" | "lead" | "allowance" | "session" | "settings";

export type Changes = Record<string, [unknown, unknown] | "changed">;

/** How long rows are kept. The table itself refuses to drop younger ones (migration 0038). */
const KEEP = "2 years";

/** Names to show for an entity when the caller didn't pass one: looked up once, at the moment of the change. */
const NAMED: Partial<Record<EntityType, [table: string, column: string]>> = {
  user: ["users", "name"],
  team: ["teams", "name"],
  task: ["tasks", "title"],
  client: ["clients", "name"],
  company: ["client_companies", "name"],
  project: ["projects", "name"],
  lead: ["leads", "name"],
};

export async function labelOf(type: EntityType, id: number): Promise<string | null> {
  const where = NAMED[type];
  if (!where) return null;
  const rows = await db.execute<{ v: string }>(
    sql`select ${sql.identifier(where[1])} as v from ${sql.identifier(where[0])} where id = ${id} limit 1`,
  );
  return rows[0]?.v ?? null;
}

/**
 * Records one important change for HR → Activity. Called after the change succeeded. The actor is whoever is signed
 * in, unless `actorId` says otherwise (sign-in, where there is no session yet). A failure here is logged to the
 * server console and never undoes or blocks the change itself.
 */
export async function logActivity(e: {
  action: string;
  type: EntityType;
  id?: number | null;
  label?: string | null;
  changes?: Changes | null;
  actorId?: number | null;
}) {
  try {
    const actorId = e.actorId !== undefined ? e.actorId : ((await getAuth())?.user.id ?? null);
    const label = e.label ?? (e.id != null ? await labelOf(e.type, e.id) : null);
    await db.insert(schema.activityLog).values({
      actorId,
      action: e.action,
      entityType: e.type,
      entityId: e.id ?? null,
      entityLabel: label,
      changes: e.changes && Object.keys(e.changes).length ? e.changes : null,
    });
  } catch (err) {
    console.error("activity log:", err);
  }
}

const norm = (v: unknown): unknown => {
  if (v instanceof Date) return v.toISOString();
  if (v === undefined || v === "") return null;
  return v;
};

/**
 * The fields of `after` that differ from `before`, as { field: [before, after] }. Fields in `hidden` are only marked
 * "changed" (personal details whose values shouldn't sit in a log). Fields `after` doesn't mention are left out.
 */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>, hidden: (keyof T)[] = []): Changes {
  const out: Changes = {};
  for (const key of Object.keys(after) as (keyof T & string)[]) {
    const a = norm(before[key]);
    const b = norm(after[key]);
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out[key] = hidden.includes(key) ? "changed" : [a, b];
  }
  return out;
}

/** Drops rows older than two years. Cheap; HR → Activity calls it when it opens. */
export async function pruneActivity() {
  await db.delete(schema.activityLog).where(lt(schema.activityLog.at, sql`now() - ${KEEP}::interval`));
}
