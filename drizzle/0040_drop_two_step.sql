ALTER TABLE "auth_sessions" DROP COLUMN IF EXISTS "mfa_pending";--> statement-breakpoint
ALTER TABLE "auth_sessions" DROP COLUMN IF EXISTS "mfa_failures";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "totp_secret";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "totp_enabled_at";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN IF EXISTS "totp_last_step";