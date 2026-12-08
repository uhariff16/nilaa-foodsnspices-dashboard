-- ==============================================================================
-- NILAA FOODS & SPICES — UNIFIED MONTHLY CLOSING & FROZEN PROFIT PAYOUTS SYSTEM
-- Purpose:
--   1. Authoritative monthly_closings ledger with immutable financial/payout/stock snapshots.
--   2. Append-only monthly_closing_audit_logs capturing closes, reopens, overrides,
--      variance carry-forwards, and any post-close Admin edits across operational tables.
--   3. Freeze paid profit_payouts (is_frozen = true) so subsequent Sales/Expense changes
--      NEVER alter already-paid partner amounts; support audited variance carry-forward
--      into the next open month.
--   4. Allow closing a month with pending payouts (pay off later & freeze upon payment).
--   5. Lock all operational tables (transactions, production_logs, invoice_discounts,
--      employee_attendance, employee_payments) for non-admins when a month is closed,
--      while allowing Admin undo/edits with mandatory automatic audit logging.
-- Target: Supabase PostgreSQL (Idempotent)
-- ==============================================================================

-- 0. ENSURE ADMIN HELPER EXISTS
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
GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated;

-- 1. MONTHLY CLOSINGS TABLE (Single Source of Truth)
CREATE TABLE IF NOT EXISTS public.monthly_closings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_year TEXT NOT NULL UNIQUE,                 -- e.g. 'Aug 2026'
    period_start DATE NOT NULL UNIQUE,               -- e.g. '2026-08-01'
    status TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open', 'closed')),
    financial_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    payouts_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    stock_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    closed_by UUID REFERENCES auth.users(id),
    closed_by_email TEXT,
    closed_at TIMESTAMPTZ,
    closing_notes TEXT,
    reopened_by UUID REFERENCES auth.users(id),
    reopened_by_email TEXT,
    reopened_at TIMESTAMPTZ,
    reopen_reason TEXT,
    revision_count INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_monthly_closings_period ON public.monthly_closings(period_start DESC);
CREATE INDEX IF NOT EXISTS idx_monthly_closings_status ON public.monthly_closings(status);

-- 2. APPEND-ONLY MONTHLY CLOSING AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.monthly_closing_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_year TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN (
        'close', 'reopen', 'reclose',
        'payout_frozen', 'payout_admin_override',
        'variance_carry_forward', 'admin_post_close_edit'
    )),
    actor_id UUID REFERENCES auth.users(id),
    actor_email TEXT,
    reason TEXT,
    target_table TEXT,
    target_record_id TEXT,
    before_state JSONB,
    after_state JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mc_audit_month ON public.monthly_closing_audit_logs(month_year, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mc_audit_created ON public.monthly_closing_audit_logs(created_at DESC);

-- Prevent UPDATE/DELETE on audit logs
CREATE OR REPLACE FUNCTION public.trg_mc_audit_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION '403_AUDIT_IMMUTABLE: monthly_closing_audit_logs is append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_mc_audit_immutable ON public.monthly_closing_audit_logs;
CREATE TRIGGER trg_mc_audit_immutable
BEFORE UPDATE OR DELETE ON public.monthly_closing_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.trg_mc_audit_immutable();

-- RLS for monthly_closings & monthly_closing_audit_logs
ALTER TABLE public.monthly_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_closing_audit_logs ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.monthly_closings TO anon, authenticated;
GRANT SELECT ON public.monthly_closing_audit_logs TO authenticated;

DROP POLICY IF EXISTS "monthly_closings_select_all" ON public.monthly_closings;
CREATE POLICY "monthly_closings_select_all"
ON public.monthly_closings FOR SELECT
USING (true);

DROP POLICY IF EXISTS "monthly_closing_audit_select_auth" ON public.monthly_closing_audit_logs;
CREATE POLICY "monthly_closing_audit_select_auth"
ON public.monthly_closing_audit_logs FOR SELECT
TO authenticated
USING (public.is_current_user_admin());

-- 3. ENHANCE profit_payouts FOR IMMUTABLE PAID FREEZING & VARIANCE CARRY-FORWARD
ALTER TABLE public.profit_payouts
    ADD COLUMN IF NOT EXISTS is_frozen BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS stakeholder_percent NUMERIC,
    ADD COLUMN IF NOT EXISTS net_profit_at_payout NUMERIC,
    ADD COLUMN IF NOT EXISTS carry_forward_adjustment NUMERIC NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS carry_forward_notes TEXT,
    ADD COLUMN IF NOT EXISTS variance_carried_to_month TEXT,
    ADD COLUMN IF NOT EXISTS variance_carried_amount NUMERIC NOT NULL DEFAULT 0;

-- Backfill: freeze all already-paid historical payouts
UPDATE public.profit_payouts
SET is_frozen = true
WHERE status = 'paid' AND is_frozen = false;

-- Ensure profit_payouts RLS uses user_roles / is_current_user_admin cleanly
DROP POLICY IF EXISTS "Admins have full access to profit_payouts" ON public.profit_payouts;
CREATE POLICY "Admins have full access to profit_payouts"
ON public.profit_payouts FOR ALL
TO authenticated
USING (public.is_current_user_admin())
WITH CHECK (public.is_current_user_admin());

-- Trigger: Freeze paid profit payouts so amount/status cannot be silently altered or deleted
CREATE OR REPLACE FUNCTION public.trg_freeze_paid_profit_payout()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_in_rpc BOOLEAN := (current_setting('nfs.in_admin_closing_rpc', true) = 'true');
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'paid' THEN
            NEW.is_frozen := true;
            NEW.paid_at := COALESCE(NEW.paid_at, now());
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Automatically freeze when transitioning from pending -> paid
        IF OLD.status <> 'paid' AND NEW.status = 'paid' THEN
            NEW.is_frozen := true;
            NEW.paid_at := COALESCE(NEW.paid_at, now());
            RETURN NEW;
        END IF;

        -- Protect already-paid/frozen payouts from direct edits (except carry-forward tracking)
        IF (OLD.is_frozen = true OR OLD.status = 'paid') AND NOT v_in_rpc THEN
            IF (NEW.amount IS DISTINCT FROM OLD.amount OR NEW.status IS DISTINCT FROM OLD.status) THEN
                RAISE EXCEPTION '403_PAYOUT_FROZEN: Paid profit share is frozen. Use audited Admin Override with a reason to modify or undo.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    IF TG_OP = 'DELETE' THEN
        IF (OLD.is_frozen = true OR OLD.status = 'paid') AND NOT v_in_rpc THEN
            RAISE EXCEPTION '403_PAYOUT_FROZEN: Paid profit share is frozen and cannot be deleted directly.'
                USING ERRCODE = '42501';
        END IF;
        RETURN OLD;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_freeze_paid_profit_payout ON public.profit_payouts;
CREATE TRIGGER trg_freeze_paid_profit_payout
BEFORE INSERT OR UPDATE OR DELETE ON public.profit_payouts
FOR EACH ROW EXECUTE FUNCTION public.trg_freeze_paid_profit_payout();

-- 4. CLOSED-MONTH GUARD & AUTOMATIC ADMIN POST-CLOSE AUDIT TRIGGER
CREATE OR REPLACE FUNCTION public.get_closed_month_year(p_date DATE)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT month_year
    FROM public.monthly_closings
    WHERE period_start = date_trunc('month', p_date)::date
      AND status = 'closed'
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.internal_log_mc_audit(
    p_month_year TEXT,
    p_action TEXT,
    p_reason TEXT,
    p_target_table TEXT,
    p_target_record_id TEXT,
    p_before JSONB,
    p_after JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    INSERT INTO public.monthly_closing_audit_logs (
        month_year, action, actor_id, actor_email,
        reason, target_table, target_record_id, before_state, after_state
    ) VALUES (
        p_month_year,
        p_action,
        auth.uid(),
        COALESCE(auth.jwt() ->> 'email', current_user),
        p_reason,
        p_target_table,
        p_target_record_id,
        p_before,
        p_after
    );
END;
$$;
REVOKE ALL ON FUNCTION public.internal_log_mc_audit(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_enforce_month_closed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_date_col TEXT := TG_ARGV[0];
    v_new_date DATE;
    v_old_date DATE;
    v_closed_month TEXT;
    v_record_id TEXT;
BEGIN
    -- Allow superuser/service migrations without friction
    IF current_user NOT IN ('anon', 'authenticated') THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        v_new_date := (to_jsonb(NEW) ->> v_date_col)::date;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        v_old_date := (to_jsonb(OLD) ->> v_date_col)::date;
    END IF;

    v_closed_month := COALESCE(
        CASE WHEN v_old_date IS NOT NULL THEN public.get_closed_month_year(v_old_date) END,
        CASE WHEN v_new_date IS NOT NULL THEN public.get_closed_month_year(v_new_date) END
    );

    IF v_closed_month IS NOT NULL THEN
        IF NOT public.is_current_user_admin() THEN
            RAISE EXCEPTION '403_MONTH_CLOSED: Period "%" is closed. Only Admin can modify or reopen a closed month.', v_closed_month
                USING ERRCODE = '42501';
        ELSE
            -- Admin override is allowed on closed months and automatically audited
            v_record_id := COALESCE(
                CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ->> 'id' END,
                CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ->> 'id' END
            );
            PERFORM public.internal_log_mc_audit(
                v_closed_month,
                'admin_post_close_edit',
                format('Admin %s on closed month (%s)', TG_OP, TG_TABLE_NAME),
                TG_TABLE_NAME,
                v_record_id,
                CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
                CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
            );
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

-- Attach guard trigger to all operational financial/stock/production/attendance tables (if they exist)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'transactions') THEN
        DROP TRIGGER IF EXISTS trg_06_enforce_month_closed ON public.transactions;
        CREATE TRIGGER trg_06_enforce_month_closed
        BEFORE INSERT OR UPDATE OR DELETE ON public.transactions
        FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_month_closed('date');
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'production_logs') THEN
        DROP TRIGGER IF EXISTS trg_06_enforce_month_closed ON public.production_logs;
        CREATE TRIGGER trg_06_enforce_month_closed
        BEFORE INSERT OR UPDATE OR DELETE ON public.production_logs
        FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_month_closed('date');
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'invoice_discounts') THEN
        DROP TRIGGER IF EXISTS trg_06_enforce_month_closed ON public.invoice_discounts;
        CREATE TRIGGER trg_06_enforce_month_closed
        BEFORE INSERT OR UPDATE OR DELETE ON public.invoice_discounts
        FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_month_closed('discount_date');
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_attendance') THEN
        DROP TRIGGER IF EXISTS trg_06_enforce_month_closed ON public.employee_attendance;
        CREATE TRIGGER trg_06_enforce_month_closed
        BEFORE INSERT OR UPDATE OR DELETE ON public.employee_attendance
        FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_month_closed('date');
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'employee_payments') THEN
        DROP TRIGGER IF EXISTS trg_06_enforce_month_closed ON public.employee_payments;
        CREATE TRIGGER trg_06_enforce_month_closed
        BEFORE INSERT OR UPDATE OR DELETE ON public.employee_payments
        FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_month_closed('date');
    END IF;
END $$;

-- 5. INTERNAL HELPER: SYNC system_settings.locked_months WITH monthly_closings
CREATE OR REPLACE FUNCTION public.internal_sync_locked_months_setting()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_locked JSONB;
BEGIN
    SELECT COALESCE(jsonb_agg(month_year ORDER BY period_start), '[]'::jsonb)
    INTO v_locked
    FROM public.monthly_closings
    WHERE status = 'closed';

    INSERT INTO public.system_settings (key, value)
    VALUES ('locked_months', v_locked::text)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_sync_locked_months_setting() FROM PUBLIC, anon, authenticated;

-- 6. ADMIN RPCS FOR CLOSE, REOPEN, PAYOUT OVERRIDE, AND VARIANCE CARRY-FORWARD

-- 6a. Close (or Re-Close) a Month
CREATE OR REPLACE FUNCTION public.close_accounting_month(
    p_month_year TEXT,
    p_period_start DATE,
    p_financial_snapshot JSONB,
    p_payouts_snapshot JSONB DEFAULT '[]'::jsonb,
    p_stock_snapshot JSONB DEFAULT '{}'::jsonb,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing RECORD;
    v_action TEXT := 'close';
    v_rev INT := 1;
    v_row RECORD;
BEGIN
    IF NOT public.is_current_user_admin() THEN
        RAISE EXCEPTION '403_FORBIDDEN: Only Administrators can close a month.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_existing FROM public.monthly_closings WHERE month_year = p_month_year;

    IF FOUND THEN
        v_action := 'reclose';
        v_rev := COALESCE(v_existing.revision_count, 1) + 1;
        UPDATE public.monthly_closings
        SET status = 'closed',
            financial_snapshot = COALESCE(p_financial_snapshot, '{}'::jsonb),
            payouts_snapshot = COALESCE(p_payouts_snapshot, '[]'::jsonb),
            stock_snapshot = COALESCE(p_stock_snapshot, '{}'::jsonb),
            closed_by = auth.uid(),
            closed_by_email = COALESCE(auth.jwt() ->> 'email', 'Admin'),
            closed_at = now(),
            closing_notes = p_notes,
            revision_count = v_rev,
            updated_at = now()
        WHERE id = v_existing.id
        RETURNING * INTO v_row;
    ELSE
        INSERT INTO public.monthly_closings (
            month_year, period_start, status,
            financial_snapshot, payouts_snapshot, stock_snapshot,
            closed_by, closed_by_email, closed_at, closing_notes, revision_count
        ) VALUES (
            p_month_year, p_period_start, 'closed',
            COALESCE(p_financial_snapshot, '{}'::jsonb),
            COALESCE(p_payouts_snapshot, '[]'::jsonb),
            COALESCE(p_stock_snapshot, '{}'::jsonb),
            auth.uid(),
            COALESCE(auth.jwt() ->> 'email', 'Admin'),
            now(),
            p_notes,
            1
        )
        RETURNING * INTO v_row;
    END IF;

    -- Freeze any already-paid payouts for this month
    PERFORM set_config('nfs.in_admin_closing_rpc', 'true', true);
    UPDATE public.profit_payouts
    SET is_frozen = true
    WHERE month_year = p_month_year AND status = 'paid' AND is_frozen = false;

    PERFORM public.internal_sync_locked_months_setting();

    PERFORM public.internal_log_mc_audit(
        p_month_year,
        v_action,
        COALESCE(NULLIF(trim(p_notes), ''), 'Monthly closing executed'),
        'monthly_closings',
        v_row.id::text,
        CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
        to_jsonb(v_row)
    );

    RETURN jsonb_build_object('success', true, 'id', v_row.id, 'status', 'closed', 'revision', v_row.revision_count);
END;
$$;

-- 6b. Reopen / Undo Close (Admin Only, Mandatory Reason; Paid Payouts Remain Frozen!)
CREATE OR REPLACE FUNCTION public.reopen_accounting_month(
    p_month_year TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing RECORD;
    v_updated RECORD;
BEGIN
    IF NOT public.is_current_user_admin() THEN
        RAISE EXCEPTION '403_FORBIDDEN: Only Administrators can reopen a closed month.' USING ERRCODE = '42501';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION '400_REASON_REQUIRED: Please provide a clear reason to reopen a closed month.';
    END IF;

    SELECT * INTO v_existing FROM public.monthly_closings WHERE month_year = p_month_year;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404_NOT_FOUND: Month "%" is not in monthly_closings.', p_month_year;
    END IF;

    UPDATE public.monthly_closings
    SET status = 'open',
        reopened_by = auth.uid(),
        reopened_by_email = COALESCE(auth.jwt() ->> 'email', 'Admin'),
        reopened_at = now(),
        reopen_reason = trim(p_reason),
        updated_at = now()
    WHERE id = v_existing.id
    RETURNING * INTO v_updated;

    PERFORM public.internal_sync_locked_months_setting();

    PERFORM public.internal_log_mc_audit(
        p_month_year,
        'reopen',
        trim(p_reason),
        'monthly_closings',
        v_existing.id::text,
        to_jsonb(v_existing),
        to_jsonb(v_updated)
    );

    RETURN jsonb_build_object('success', true, 'month_year', p_month_year, 'status', 'open');
END;
$$;

-- 6c. Audited Admin Override / Undo on a Frozen Paid Profit Payout
CREATE OR REPLACE FUNCTION public.admin_override_profit_payout(
    p_payout_id UUID,
    p_new_status TEXT,
    p_new_amount NUMERIC,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_old RECORD;
    v_new RECORD;
BEGIN
    IF NOT public.is_current_user_admin() THEN
        RAISE EXCEPTION '403_FORBIDDEN: Only Administrators can override frozen profit payouts.' USING ERRCODE = '42501';
    END IF;

    IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION '400_REASON_REQUIRED: A reason is required to undo or edit a frozen payout.';
    END IF;

    IF p_new_status NOT IN ('pending', 'paid') THEN
        RAISE EXCEPTION '400_INVALID_STATUS: Status must be pending or paid.';
    END IF;

    SELECT * INTO v_old FROM public.profit_payouts WHERE id = p_payout_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404_NOT_FOUND: Payout record not found.';
    END IF;

    PERFORM set_config('nfs.in_admin_closing_rpc', 'true', true);

    UPDATE public.profit_payouts
    SET status = p_new_status,
        amount = COALESCE(p_new_amount, amount),
        is_frozen = (p_new_status = 'paid'),
        paid_at = CASE WHEN p_new_status = 'paid' THEN COALESCE(paid_at, now()) ELSE NULL END,
        updated_at = now()
    WHERE id = p_payout_id
    RETURNING * INTO v_new;

    PERFORM public.internal_log_mc_audit(
        v_old.month_year,
        'payout_admin_override',
        trim(p_reason),
        'profit_payouts',
        p_payout_id::text,
        to_jsonb(v_old),
        to_jsonb(v_new)
    );

    RETURN jsonb_build_object('success', true, 'payout', to_jsonb(v_new));
END;
$$;

-- 6d. Carry Forward Post-Payout Variance into Next Open Month
CREATE OR REPLACE FUNCTION public.carry_forward_payout_variance(
    p_source_payout_id UUID,
    p_target_month_year TEXT,
    p_variance_amount NUMERIC,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_src RECORD;
    v_target RECORD;
    v_target_closed BOOLEAN;
    v_note TEXT;
BEGIN
    IF NOT public.is_current_user_admin() THEN
        RAISE EXCEPTION '403_FORBIDDEN: Only Administrators can carry forward payout variances.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_src FROM public.profit_payouts WHERE id = p_source_payout_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION '404_NOT_FOUND: Source payout not found.';
    END IF;

    -- Carry-forward applies from Jan 2027 onwards; 2026 and prior paid periods remain as settled
    IF to_date('01 ' || v_src.month_year, 'DD Mon YYYY') < DATE '2027-01-01' THEN
        RAISE EXCEPTION '400_PRE_CUTOVER_PERIOD: Profit variance carry-forward is enabled from Jan 2027 onwards (2026 and prior paid periods remain as settled).';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.monthly_closings WHERE month_year = p_target_month_year AND status = 'closed'
    ) INTO v_target_closed;

    IF v_target_closed THEN
        RAISE EXCEPTION '403_TARGET_CLOSED: Target month "%" is closed. Choose an open month.', p_target_month_year;
    END IF;

    IF p_variance_amount IS NULL OR ABS(p_variance_amount) < 0.01 THEN
        RAISE EXCEPTION '400_ZERO_VARIANCE: Variance amount must be non-zero.';
    END IF;

    v_note := format(
        'Variance carry-forward from %s (%s₹%s)%s',
        v_src.month_year,
        CASE WHEN p_variance_amount >= 0 THEN '+' ELSE '-' END,
        round(ABS(p_variance_amount), 2),
        CASE WHEN p_reason IS NOT NULL AND length(trim(p_reason)) > 0 THEN ': ' || trim(p_reason) ELSE '' END
    );

    PERFORM set_config('nfs.in_admin_closing_rpc', 'true', true);

    -- Upsert target month payout with adjustment (if target already exists & unpaid, accumulate adjustment)
    SELECT * INTO v_target
    FROM public.profit_payouts
    WHERE stakeholder_id = v_src.stakeholder_id AND month_year = p_target_month_year;

    IF FOUND THEN
        IF v_target.status = 'paid' THEN
            RAISE EXCEPTION '403_TARGET_PAID: Stakeholder payout for "%" is already paid. Choose a later open month.', p_target_month_year;
        END IF;

        UPDATE public.profit_payouts
        SET carry_forward_adjustment = COALESCE(carry_forward_adjustment, 0) + p_variance_amount,
            carry_forward_notes = CASE
                WHEN carry_forward_notes IS NOT NULL AND length(trim(carry_forward_notes)) > 0
                    THEN carry_forward_notes || ' | ' || v_note
                ELSE v_note
            END,
            updated_at = now()
        WHERE id = v_target.id
        RETURNING * INTO v_target;
    ELSE
        INSERT INTO public.profit_payouts (
            stakeholder_id, month_year, amount, status, is_frozen,
            carry_forward_adjustment, carry_forward_notes
        ) VALUES (
            v_src.stakeholder_id, p_target_month_year, 0, 'pending', false,
            p_variance_amount, v_note
        )
        RETURNING * INTO v_target;
    END IF;

    -- Mark variance as carried on source payout so it is not double-counted
    UPDATE public.profit_payouts
    SET variance_carried_to_month = p_target_month_year,
        variance_carried_amount = COALESCE(variance_carried_amount, 0) + p_variance_amount,
        updated_at = now()
    WHERE id = v_src.id;

    PERFORM public.internal_log_mc_audit(
        v_src.month_year,
        'variance_carry_forward',
        v_note,
        'profit_payouts',
        v_src.id::text,
        to_jsonb(v_src),
        jsonb_build_object('target_month', p_target_month_year, 'target_payout_id', v_target.id, 'variance_amount', p_variance_amount)
    );

    RETURN jsonb_build_object(
        'success', true,
        'source_month', v_src.month_year,
        'target_month', p_target_month_year,
        'variance_amount', p_variance_amount
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_accounting_month(TEXT, DATE, JSONB, JSONB, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_accounting_month(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_override_profit_payout(UUID, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.carry_forward_payout_variance(UUID, TEXT, NUMERIC, TEXT) TO authenticated;
