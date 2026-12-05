// Plain module, so the server page and the client switch share the name.
/** Whether /tasks2 groups the To do list by due date ("due", the default) or shows one list ("none"). */
export const GROUP_COOKIE = "tasks2_group";

/** Remembers the choice in the browser for a year (client only). */
export function saveGroupChoice(grouped: boolean) {
  document.cookie = `${GROUP_COOKIE}=${grouped ? "due" : "none"}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}
