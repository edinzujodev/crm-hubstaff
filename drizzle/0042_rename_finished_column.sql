-- The tasks list's "Finished" column is now called "Completed on": keep it hidden for people who hid it.
UPDATE "users"
SET "hidden_task_columns" = (
  SELECT COALESCE(jsonb_agg(CASE WHEN v = '"Finished"'::jsonb THEN '"Completed on"'::jsonb ELSE v END), '[]'::jsonb)
  FROM jsonb_array_elements("hidden_task_columns") AS v
)
WHERE "hidden_task_columns" @> '["Finished"]'::jsonb;
