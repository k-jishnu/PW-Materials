-- supabase/migrations/20261231_phone_verification.sql
-- Adds mobile verification tracking columns to public.profiles safely and idempotently.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mobile_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mobile_verified_at TIMESTAMPTZ;
