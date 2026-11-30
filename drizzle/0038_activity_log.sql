CREATE TABLE IF NOT EXISTS "activity_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" integer,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer,
	"entity_label" text,
	"changes" jsonb
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_at_idx" ON "activity_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_actor_idx" ON "activity_log" USING btree ("actor_id","at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "activity_log_entity_idx" ON "activity_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
-- History can't be rewritten: no row is ever changed, and a row can only be removed once it is two years old.
-- (Removing a person only clears actor_id, which the foreign key does as an UPDATE of that column alone.)
CREATE OR REPLACE FUNCTION activity_log_guard() RETURNS trigger AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF OLD.at > now() - interval '2 years' THEN
			RAISE EXCEPTION 'activity_log rows are kept for two years';
		END IF;
		RETURN OLD;
	END IF;
	IF NEW.actor_id IS NULL AND OLD.actor_id IS NOT NULL
		AND (NEW.at, NEW.action, NEW.entity_type, NEW.entity_id, NEW.entity_label, NEW.changes::text)
			IS NOT DISTINCT FROM (OLD.at, OLD.action, OLD.entity_type, OLD.entity_id, OLD.entity_label, OLD.changes::text) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'activity_log rows can''t be changed';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS "activity_log_guard" ON "activity_log";--> statement-breakpoint
CREATE TRIGGER "activity_log_guard" BEFORE UPDATE OR DELETE ON "activity_log" FOR EACH ROW EXECUTE FUNCTION activity_log_guard();
