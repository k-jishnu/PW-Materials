-- ==============================================================================
-- PW Materials: Google OAuth & Automatic Profile Creation Enhancements
-- File: supabase/migrations/20261218_google_oauth_profiles_upsert.sql
-- ==============================================================================

-- 1. Ensure authenticated users can insert their own initial profile row
-- This allows client-side upsert to succeed even if the auth.users trigger has not run.
DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles
FOR INSERT WITH CHECK (
  auth.uid() = id
);

-- 2. Update trigger to automatically assign ROOT_ADMIN to whitelisted admin
CREATE OR REPLACE FUNCTION public.handle_new_user_profile()
RETURNS TRIGGER AS $$
DECLARE
  v_full_name TEXT;
  v_mobile TEXT;
  v_provider TEXT;
BEGIN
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

  v_provider := COALESCE(
    NEW.raw_app_meta_data->>'provider',
    NEW.raw_user_meta_data->>'provider',
    'google'
  );

  -- Automatic Root Admin assignment for whitelisted application owner
  IF LOWER(NEW.email) IN ('jithendra.jishnu2005@gmail.com', 'prabha.gnana.k@gmail.com') THEN
    INSERT INTO public.profiles (
      id,
      full_name,
      email,
      mobile_number,
      role,
      approval_status,
      auth_provider,
      registration_method,
      created_at,
      updated_at,
      approved_at
    )
    VALUES (
      NEW.id,
      v_full_name,
      NEW.email,
      v_mobile,
      'ROOT_ADMIN',
      'APPROVED',
      v_provider,
      v_provider,
      timezone('utc'::text, now()),
      timezone('utc'::text, now()),
      timezone('utc'::text, now())
    )
    ON CONFLICT (id) DO UPDATE SET
      role = 'ROOT_ADMIN',
      approval_status = 'APPROVED',
      approved_at = timezone('utc'::text, now());

    RETURN NEW;
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    mobile_number,
    role,
    approval_status,
    auth_provider,
    registration_method,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    v_mobile,
    'VIEWER',
    'PENDING',
    v_provider,
    v_provider,
    timezone('utc'::text, now()),
    timezone('utc'::text, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    full_name = CASE WHEN profiles.full_name = '' THEN EXCLUDED.full_name ELSE profiles.full_name END,
    mobile_number = CASE WHEN profiles.mobile_number IS NULL OR profiles.mobile_number = '' THEN EXCLUDED.mobile_number ELSE profiles.mobile_number END;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 3. Upsert Root Admin profile if user already exists
DO $$
DECLARE
  v_admin_uid UUID;
BEGIN
  SELECT id INTO v_admin_uid FROM auth.users WHERE LOWER(email) = 'jithendra.jishnu2005@gmail.com' LIMIT 1;
  IF v_admin_uid IS NOT NULL THEN
    INSERT INTO public.profiles (
      id,
      full_name,
      email,
      role,
      approval_status,
      auth_provider,
      registration_method,
      created_at,
      updated_at,
      approved_at
    ) VALUES (
      v_admin_uid,
      'Root Administrator',
      'jithendra.jishnu2005@gmail.com',
      'ROOT_ADMIN',
      'APPROVED',
      'google',
      'google',
      timezone('utc'::text, now()),
      timezone('utc'::text, now()),
      timezone('utc'::text, now())
    )
    ON CONFLICT (id) DO UPDATE SET
      role = 'ROOT_ADMIN',
      approval_status = 'APPROVED',
      approved_at = timezone('utc'::text, now());
  END IF;
END $$;
