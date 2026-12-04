"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireAuth } from "@/lib/auth";
import { TASK_HIDEABLE_COLUMNS } from "@/lib/task-columns";

/** Remembers which columns the person switched off in the tasks list. Kept on their account, so it follows them. */
export async function saveHiddenTaskColumns(hidden: string[]) {
  const auth = await requireAuth();
  const clean = [...new Set(z.array(z.string()).max(50).parse(hidden))].filter((c) =>
    (TASK_HIDEABLE_COLUMNS as readonly string[]).includes(c),
  );
  await db.update(schema.users).set({ hiddenTaskColumns: clean }).where(eq(schema.users.id, auth.user.id));
}
