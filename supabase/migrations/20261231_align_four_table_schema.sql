-- ==============================================================================
-- PW Materials: Align Database Strictly to 4-Table Schema
-- File: supabase/migrations/20261231_align_four_table_schema.sql
--
-- Active Tables:
--   1. public.profiles   (users, roles, approval status, phone verification)
--   2. public.invoices   (uploaded bill files & bill-level totals)
--   3. public.purchases  (verified line items, vendor, date, qty, rate, amount, invoice ref)
--   4. public.materials  (unique, trimmed material names ONLY)
--
-- Removes legacy tables (if still present):
--   - public.invoice_items
--   - public.audit_logs
--
-- Updates auth trigger and admin RPCs so they never write to public.audit_logs.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

-- 1. Drop removed tables safely
DROP TABLE IF EXISTS public.invoice_items CASCADE;
DROP TABLE IF EXISTS public.audit_logs CASCADE;

-- 2. Ensure purchases has invoice_number and project reference columns
ALTER TABLE IF EXISTS public.purchases
  ADD COLUMN IF NOT EXISTS invoice_number TEXT;

ALTER TABLE IF EXISTS public.purchases
  ADD COLUMN IF NOT EXISTS project TEXT;

CREATE INDEX IF NOT EXISTS idx_purchases_invoice_number
  ON public.purchases(invoice_number);

-- 3. Guard unique material names in public.materials (case-insensitive, trimmed)
--    If duplicate legacy rows exist, clean them up before creating the unique index.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'materials'
  ) THEN
    IF NOT EXISTS (
      SELECT LOWER(TRIM(name))
      FROM public.materials
      WHERE name IS NOT NULL
      GROUP BY LOWER(TRIM(name))
      HAVING COUNT(*) > 1
    ) THEN
      CREATE UNIQUE INDEX IF NOT EXISTS idx_materials_unique_lower_name
        ON public.materials (LOWER(TRIM(name)));
    ELSE
      RAISE NOTICE 'Duplicate names detected in public.materials. Deduplicate rows before applying idx_materials_unique_lower_name.';
    END IF;
  END IF;
END $$;

-- 4. Update new-user trigger to remove deleted audit_logs inserts
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER AS $$
DECLARE
  v_provider TEXT;
  v_full_name TEXT;
  v_mobile TEXT;
  v_is_root_admin BOOLEAN;
BEGIN
  v_provider := COALESCE(
    NEW.raw_app_meta_data->>'provider',
    NEW.raw_user_meta_data->>'provider',
    'email'
  );

  v_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(NEW.email, '@', 1)
  );

  v_mobile := COALESCE(
    NEW.raw_user_meta_data->>'mobile_number',
    NEW.raw_user_meta_data->>'phone',
    NEW.phone,
    ''
  );

  v_is_root_admin := LOWER(COALESCE(NEW.email, '')) IN (
    'jithendra.jishnu2005@gmail.com',
    'prabha.gnana.k@gmail.com'
  );

  IF v_is_root_admin THEN
    INSERT INTO public.profiles (
      id, full_name, email, mobile_number, role, approval_status,
      auth_provider, registration_method, created_at, updated_at, approved_at
    )
    VALUES (
      NEW.id, v_full_name, NEW.email, v_mobile, 'ROOT_ADMIN', 'APPROVED',
      v_provider, v_provider, timezone('utc'::text, now()), timezone('utc'::text, now()), timezone('utc'::text, now())
    )
    ON CONFLICT (id) DO UPDATE SET
      role = 'ROOT_ADMIN',
      approval_status = 'APPROVED',
      approved_at = timezone('utc'::text, now());
    RETURN NEW;
  END IF;

  INSERT INTO public.profiles (
    id, full_name, email, mobile_number, role, approval_status,
    auth_provider, registration_method, created_at, updated_at
  )
  VALUES (
    NEW.id, v_full_name, NEW.email, v_mobile, 'VIEWER', 'PENDING',
    v_provider, v_provider, timezone('utc'::text, now()), timezone('utc'::text, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = CASE WHEN profiles.full_name = '' THEN EXCLUDED.full_name ELSE profiles.full_name END,
    mobile_number = CASE WHEN profiles.mobile_number IS NULL OR profiles.mobile_number = '' THEN EXCLUDED.mobile_number ELSE profiles.mobile_number END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Update admin RPC functions (no audit_logs inserts)
CREATE OR REPLACE FUNCTION public.admin_approve_user(
  target_user_id UUID,
  assigned_role public.user_role DEFAULT 'EDITOR'
)
RETURNS BOOLEAN AS $$
DECLARE
  v_caller_role public.user_role;
BEGIN
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = auth.uid() AND approval_status = 'APPROVED';

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('ROOT_ADMIN', 'ADMIN') THEN
    RAISE EXCEPTION 'Access denied. Only authorized administrators can approve users.';
  END IF;

  IF assigned_role IN ('ROOT_ADMIN', 'ADMIN') AND v_caller_role != 'ROOT_ADMIN' THEN
    RAISE EXCEPTION 'Access denied. Only ROOT_ADMIN can assign administrator roles.';
  END IF;

  UPDATE public.profiles
  SET approval_status = 'APPROVED',
      role = assigned_role,
      approved_at = timezone('utc'::text, now()),
      approved_by = auth.uid()
  WHERE id = target_user_id;

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.admin_set_user_status(
  target_user_id UUID,
  new_status public.approval_status
)
RETURNS BOOLEAN AS $$
DECLARE
  v_caller_role public.user_role;
  v_target_role public.user_role;
BEGIN
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = auth.uid() AND approval_status = 'APPROVED';

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('ROOT_ADMIN', 'ADMIN') THEN
    RAISE EXCEPTION 'Access denied. Only authorized administrators can change user status.';
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = target_user_id;

  IF v_target_role = 'ROOT_ADMIN' AND v_caller_role != 'ROOT_ADMIN' THEN
    RAISE EXCEPTION 'Access denied. Cannot modify status of a ROOT_ADMIN.';
  END IF;

  UPDATE public.profiles
  SET approval_status = new_status
  WHERE id = target_user_id;

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.admin_update_user_role(
  target_user_id UUID,
  new_role public.user_role
)
RETURNS BOOLEAN AS $$
DECLARE
  v_caller_role public.user_role;
  v_target_role public.user_role;
BEGIN
  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = auth.uid() AND approval_status = 'APPROVED';

  IF v_caller_role IS NULL OR v_caller_role NOT IN ('ROOT_ADMIN', 'ADMIN') THEN
    RAISE EXCEPTION 'Access denied. Only authorized administrators can change user roles.';
  END IF;

  SELECT role INTO v_target_role FROM public.profiles WHERE id = target_user_id;

  IF (v_target_role = 'ROOT_ADMIN' OR new_role = 'ROOT_ADMIN') AND v_caller_role != 'ROOT_ADMIN' THEN
    RAISE EXCEPTION 'Access denied. Only ROOT_ADMIN can grant or revoke ROOT_ADMIN role.';
  END IF;

  UPDATE public.profiles
  SET role = new_role
  WHERE id = target_user_id;

  RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
