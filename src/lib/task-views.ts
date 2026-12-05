// Plain module (no server imports), so client components can use these values too.

/**
 * The lists of /tasks2: what is left to do, what waits for review, what is done, and the trash. "recurring" manages
 * the repeating series (reached from the Recurring chip, not a tab).
 */
export const TASK_VIEWS = ["todo", "review", "done", "recurring", "trash"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];

/** Sections of the To do list, by due date. */
export const DUE_GROUPS = ["overdue", "today", "week", "later", "none"] as const;
export type DueGroup = (typeof DUE_GROUPS)[number];
