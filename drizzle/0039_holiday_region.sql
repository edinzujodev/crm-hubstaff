DO $$ BEGIN
  CREATE TYPE "public"."holiday_region" AS ENUM('ba', 'us');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
ALTER TABLE "holidays" ADD COLUMN IF NOT EXISTS "region" "holiday_region" DEFAULT 'ba' NOT NULL;
