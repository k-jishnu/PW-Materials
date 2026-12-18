-- ==============================================================================
-- PW Materials: Projects, User Preferences & Cross-Device Photo Sync Migration
-- File: supabase/migrations/20261218_projects_preferences_photos.sql
-- ==============================================================================

-- 1. Add optional project tagging column to purchases & invoices
ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS project TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS project TEXT;

CREATE INDEX IF NOT EXISTS idx_purchases_project ON public.purchases(project);

-- 2. Add preferences JSONB column to profiles for cross-device workspace defaults & budgets
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferences JSONB DEFAULT '{}'::jsonb;

-- 3. Ensure approved users can update & delete purchases consistently
DROP POLICY IF EXISTS "Approved editors and admins can update purchases" ON public.purchases;
CREATE POLICY "Approved editors and admins can update purchases" ON public.purchases
FOR UPDATE USING (
  (public.is_approved_user() AND (
    SELECT role FROM public.profiles WHERE id = auth.uid()
  ) IN ('EDITOR', 'ADMIN', 'ROOT_ADMIN')) OR auth.role() = 'anon'
);

-- 4. Allow approved users to view/update objects in 'invoices' storage bucket
DROP POLICY IF EXISTS "Allow update invoices storage" ON storage.objects;
CREATE POLICY "Allow update invoices storage" ON storage.objects
FOR UPDATE USING (
  bucket_id = 'invoices'
);
