-- ==============================================================================
-- NILAA FOODS & SPICES — PRODUCTION DAILY ENTRY AUTO-LOCK POLICY
-- Purpose:
--   1. Store admin-managed auto-lock settings in system_settings
--      (production_entry_lock_enabled, production_entry_lock_days; default 7 days).
--   2. Allow authorized non-admin staff (data_entry, financial_controller) to
--      add/edit/delete manual (unmanaged) production_logs ONLY within the lock window.
--   3. Automatically lock entries older than the configured window so ONLY Admins
--      can edit, delete, or back-date them.
--   4. Restrict changing production_entry_lock_* settings to Admins only.
-- Target: Supabase PostgreSQL (Idempotent)
-- ==============================================================================

-- 1. SEED DEFAULT AUTO-LOCK SETTINGS (1 Week = 7 Days)
INSERT INTO public.system_settings (key, value)
VALUES
    ('production_entry_lock_enabled', 'true'),
    ('production_entry_lock_days', '7')
ON CONFLICT (key) DO NOTHING;

-- 2. HELPER FUNCTIONS
CREATE OR REPLACE FUNCTION public.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT (
        lower(COALESCE(auth.jwt() ->> 'email', '')) = 'uhariff@gmail.com'
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE (
                ur.user_id = auth.uid()
                OR ur.id = auth.uid()
                OR lower(ur.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            )
            AND ur.role = 'admin'
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_production_date_unlocked_for_staff(p_date DATE)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_enabled TEXT;
    v_days_raw TEXT;
    v_lock_days INT := 7;
    v_today_ist DATE := timezone('Asia/Kolkata', now())::date;
BEGIN
    IF p_date IS NULL THEN
        RETURN false;
    END IF;

    SELECT value INTO v_enabled
    FROM public.system_settings
    WHERE key = 'production_entry_lock_enabled';

    IF COALESCE(v_enabled, 'true') <> 'true' THEN
        RETURN true;
    END IF;

    SELECT value INTO v_days_raw
    FROM public.system_settings
    WHERE key = 'production_entry_lock_days';

    IF v_days_raw ~ '^\d+$' THEN
        v_lock_days := GREATEST(0, v_days_raw::int);
    END IF;

    RETURN (v_today_ist - p_date) <= v_lock_days;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_production_date_unlocked_for_staff(DATE) TO authenticated;

-- 3. UPDATE RLS POLICIES ON public.production_logs
DROP POLICY IF EXISTS "production_logs_insert_authorized" ON public.production_logs;
DROP POLICY IF EXISTS "production_logs_update_authorized" ON public.production_logs;
DROP POLICY IF EXISTS "production_logs_delete_admin" ON public.production_logs;
DROP POLICY IF EXISTS "production_logs_delete_authorized" ON public.production_logs;

-- 3a. INSERT: Admin always; financial_controller / data_entry within lock window
CREATE POLICY "production_logs_insert_authorized"
ON public.production_logs FOR INSERT
TO authenticated
WITH CHECK (
    public.is_current_user_admin()
    OR (
        EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE (
                ur.user_id = auth.uid()
                OR ur.id = auth.uid()
                OR lower(ur.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            )
            AND ur.role IN ('financial_controller', 'data_entry')
        )
        AND public.is_production_date_unlocked_for_staff(date)
    )
);

-- 3b. UPDATE: Admin always; financial_controller / data_entry on manual rows within lock window
CREATE POLICY "production_logs_update_authorized"
ON public.production_logs FOR UPDATE
TO authenticated
USING (
    public.is_current_user_admin()
    OR (
        is_reconciliation_managed = false
        AND EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE (
                ur.user_id = auth.uid()
                OR ur.id = auth.uid()
                OR lower(ur.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            )
            AND ur.role IN ('financial_controller', 'data_entry')
        )
        AND public.is_production_date_unlocked_for_staff(date)
    )
)
WITH CHECK (
    public.is_current_user_admin()
    OR (
        is_reconciliation_managed = false
        AND EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE (
                ur.user_id = auth.uid()
                OR ur.id = auth.uid()
                OR lower(ur.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            )
            AND ur.role IN ('financial_controller', 'data_entry')
        )
        AND public.is_production_date_unlocked_for_staff(date)
    )
);

-- 3c. DELETE: Admin always (subject to managed trigger); staff on manual rows within lock window
CREATE POLICY "production_logs_delete_authorized"
ON public.production_logs FOR DELETE
TO authenticated
USING (
    public.is_current_user_admin()
    OR (
        is_reconciliation_managed = false
        AND EXISTS (
            SELECT 1 FROM public.user_roles ur
            WHERE (
                ur.user_id = auth.uid()
                OR ur.id = auth.uid()
                OR lower(ur.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
            )
            AND ur.role IN ('financial_controller', 'data_entry')
        )
        AND public.is_production_date_unlocked_for_staff(date)
    )
);

-- 4. DEFENSE-IN-DEPTH TRIGGER ON public.production_logs
CREATE OR REPLACE FUNCTION public.trg_enforce_production_entry_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_in_recon BOOLEAN := (current_setting('nfs.in_reconciliation_rpc', true) = 'true');
BEGIN
    -- Trusted reconciliation RPC, superuser/service sessions, and Administrators bypass staff auto-lock
    IF current_user NOT IN ('anon', 'authenticated') OR v_in_recon OR public.is_current_user_admin() THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NOT public.is_production_date_unlocked_for_staff(NEW.date) THEN
            RAISE EXCEPTION '403_ENTRY_LOCKED: Production entries older than the configured lock period cannot be added by non-admin users.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF NOT public.is_production_date_unlocked_for_staff(OLD.date)
           OR NOT public.is_production_date_unlocked_for_staff(NEW.date) THEN
            RAISE EXCEPTION '403_ENTRY_LOCKED: This production entry is locked. Only Administrators can edit entries past the lock period.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        IF NOT public.is_production_date_unlocked_for_staff(OLD.date) THEN
            RAISE EXCEPTION '403_ENTRY_LOCKED: This production entry is locked. Only Administrators can delete entries past the lock period.'
                USING ERRCODE = '42501';
        END IF;
        RETURN OLD;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_05_enforce_production_entry_lock ON public.production_logs;
CREATE TRIGGER trg_05_enforce_production_entry_lock
BEFORE INSERT OR UPDATE OR DELETE ON public.production_logs
FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_production_entry_lock();

-- 5. RESTRICT PRODUCTION LOCK SETTINGS IN system_settings TO ADMIN ONLY
CREATE OR REPLACE FUNCTION public.trg_protect_production_lock_settings()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_key TEXT := COALESCE(NEW.key, OLD.key);
BEGIN
    IF v_key IN ('production_entry_lock_enabled', 'production_entry_lock_days') THEN
        IF current_user IN ('anon', 'authenticated') AND NOT public.is_current_user_admin() THEN
            RAISE EXCEPTION '403_ADMIN_ONLY_SETTING: Only Administrators can modify "%".', v_key
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_production_lock_settings ON public.system_settings;
CREATE TRIGGER trg_protect_production_lock_settings
BEFORE INSERT OR UPDATE OR DELETE ON public.system_settings
FOR EACH ROW EXECUTE FUNCTION public.trg_protect_production_lock_settings();
