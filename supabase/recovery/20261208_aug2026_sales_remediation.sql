-- ==============================================================================
-- NILAA FOODS & SPICES — AUGUST 2026 SALES DUPLICATE & AMENDMENT REMEDIATION
-- Date: 2026-12-08
-- Purpose:
--   Remove 81 verified erroneous rows in public.transactions for Aug 2026:
--     1. 78 synthetic INV-MISSING-* rows (57 Sales + 21 Invoice Total = ₹88,570.00)
--        from the misclassified 2026-08-07T06:14 UTC batch (100% duplicate of
--        real credit invoices inv-3496..inv-3540).
--     2. 2 stale pre-amendment rows on inv-3553 (2026-08-06, sulaiman delivery):
--        old item ₹140 + old Invoice Total ₹140 (replaced in POS by ₹80 item).
--     3. 1 stale Invoice Total row (₹330) on inv-3753 (2026-08-27, cash),
--        superseded by the final ₹2,340 Invoice Total row.
--
-- Safety:
--   - Wrapped in a single transaction (BEGIN ... COMMIT).
--   - Deletes strictly by exact verified primary-key UUIDs.
--   - Aborts & rolls back automatically if post-delete totals do not equal
--     the exact authoritative POS total (₹6,34,750.00 / 303 invoices / 411 lines).
-- ==============================================================================

BEGIN;

DO $$
DECLARE
    v_target_ids UUID[] := ARRAY[
        -- 78 INV-MISSING-* rows (57 Sales + 21 Invoice Total, created 2026-08-07T06:14 UTC)
        '1ebdd114-2061-43bb-81fd-9c6e894411fd', '3771606e-9082-4b6b-a769-3ea793647819',
        '3bce340b-64c1-4890-9b88-d133f89ec282', '40151ee6-0054-40a5-94f6-b49ae1b91d89',
        '47d08021-41a6-4e6b-b2c5-5f59c7afdb14', '4c3e969f-e8a3-42fc-ad98-e8f9d011502c',
        '523fb2c1-e2de-42a4-820d-9466b78da8ab', '57c4ee52-915e-4483-aaa6-16fba4532218',
        '596551be-0552-434f-8a72-254d2ac36ba8', '5bdce71d-c746-4586-8e8b-b34684d04549',
        '6ff5e2ec-fe70-4576-8e07-cf1bfbffd10e', '731bc513-9761-413f-8dce-101ed7622043',
        '7558af98-2b6e-4fb5-8936-97e4fe3bc59d', '76995bb3-0b6d-4505-9cd8-7e1f41aa5314',
        '81ca6878-c482-4172-aa88-436b1a804808', '8f35d327-cff9-44ba-917c-2816bfdedcd9',
        '9a1deb26-4dba-40c9-9def-baa49f6406d2', '9f414200-372f-4bc7-9720-b31251c9f433',
        'a0a48b3e-7646-4e3f-b7bf-90202ebe6054', 'abf6ac4e-c9cd-4cfa-88d6-533a12594079',
        'b310a77c-0360-4a21-b715-b5e8e008c245', 'bbd663bc-f170-420e-b45f-855e04fda694',
        'bc422286-13d9-4383-848d-f1ca3b1dc0fd', 'bf848668-d9a0-4ba2-82e4-4f0be4a64680',
        'c607e6c9-8375-483d-afe8-2932c0c824b2', 'd3d1f00c-3ec8-443e-8115-101aaaf51eb3',
        'd4033950-f6b2-4566-8363-11158009f7e6', 'dd2a5c06-4401-4155-9cd2-b3c5f37ee7c6',
        'e52a422e-7c97-44d8-b009-169f493114e4', 'f1afe7a1-c560-45b5-a338-db87e69c221d',
        'fb6b8094-a817-4209-9044-0a87ad727ddc', 'fc40edc8-8c27-48f2-a1eb-07da208c605c',
        'fe079a52-096a-4ed3-9099-08f46330fda6', 'fe70bcfe-dbc3-42dd-861a-e54f7e53df18',
        '007950a5-da70-40cb-98dc-8aaa92bca88f', '033189f8-fb19-47ef-b082-546530f98562',
        '19b42249-65e5-45b5-b734-87b6fc5fbe67', '258359f7-f7b8-475c-a4a7-80a310496c8f',
        '3313d2ba-a4d3-4535-84e3-180c38d80e38', '3f91a8bc-548e-4f19-afa6-79e7a198696b',
        '401537e0-0f31-4740-a287-ad2aec611153', '5b07fd92-78a0-4afe-a3ec-595f08e21dfb',
        '974c34e0-fcb2-41f5-9f79-1c9f9762ebd3', '9e40fbe1-cd05-478b-bcf7-3879e3028fab',
        'e92225e9-869c-4f4d-a8bd-4557e06d7305', 'f4c485c0-8440-4a41-a4b0-ae3b7966897f',
        '0c335162-37eb-411c-8838-c5cf5aeda1bf', '1eeedb50-ab2c-4d32-8773-416998bb3fdc',
        '22dc2fb2-8f87-4c3d-8712-a613da20d28e', '6333863a-036b-45cc-baea-1e150f419523',
        '639dc3ce-0beb-4766-9392-a6bb93bd3836', '6f65fd27-e0a1-411d-a59a-0d02006ac314',
        '734e5ce8-2728-4d49-bc07-a275e46eb59c', '7c938d98-c44a-4a2f-a2de-a2b19b012712',
        '85d4d128-ed3d-4691-b9e5-d3ad019bc841', '99ea0ba2-6e75-443e-8b40-9d52bf0e3434',
        'a702b01d-0098-42a3-a1c1-6b66d38323e3', 'b8e48956-ac98-40da-aa0c-dcf921b760cd',
        'fbb353c1-77b7-459d-ae77-5074c111cf27', 'fdafade3-ad00-476c-8cbf-10f6c60b7008',
        '41771d2d-f8eb-4bb4-b7ab-d47141493b3c', '44230963-e05d-4c36-a044-e31f3bf48245',
        '48239a12-e18a-43c2-b75a-05633bb290b0', '4c27a457-4302-4677-9fd3-65487236a3e4',
        '7190297c-9ad0-4863-931e-4402edc412de', '7c26f369-071d-4a2c-ae0e-18053887a899',
        '8d6a73ec-1844-4d8a-ad43-9f6e51b6ea63', 'bfa7442d-4cfd-449f-8409-9d5e9bbdda94',
        'db411445-2157-464b-a21e-459b6c57e71b', 'e05a6b36-57c9-4476-9d6b-4fd7b3fd9f3b',
        '301c5f37-47b4-4668-88f6-d1e9b00bafff', '3a4000ce-de07-4992-8c3a-8bbd808b2ead',
        '3c2ef7bd-acc5-4149-8051-4b3ae6981ef9', '78e8aa0e-61a3-48e6-a42f-5187a73e4452',
        'b103a6f5-bfb6-4f87-9aee-00c5c8e2f5e6', 'b333d80d-b1b7-4b9a-b409-e6fee67228b7',
        'b9371273-ae35-4b7b-8fb9-5540c8863c7a', 'be6d3d8d-4ebc-4518-a7a6-d816efb83040',
        -- 2 stale pre-amendment rows for inv-3553 (old ₹140 item + old ₹140 Invoice Total)
        '62dd3920-d828-490f-9a6c-46bb85d3be94', '634330ba-e1c9-4ece-b509-a1215a82f9e7',
        -- 1 stale superseded Invoice Total (₹330) for inv-3753
        'b08c1dbc-faf3-4cc5-a6de-fcbf75d1c6cf'
    ]::UUID[];

    v_deleted_count INT;
    v_sales_count INT;
    v_sales_inv_count INT;
    v_sales_sum NUMERIC;
    v_tot_count INT;
    v_tot_sum NUMERIC;
BEGIN
    DELETE FROM public.transactions
    WHERE id = ANY(v_target_ids)
      AND date BETWEEN '2026-08-01' AND '2026-08-31';

    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;

    -- Verify post-cleanup August 2026 totals match authoritative POS file exactly
    SELECT COUNT(*), COUNT(DISTINCT invoice_no), COALESCE(SUM(amount), 0)
    INTO v_sales_count, v_sales_inv_count, v_sales_sum
    FROM public.transactions
    WHERE date BETWEEN '2026-08-01' AND '2026-08-31'
      AND payment_mode = 'Sales';

    SELECT COUNT(*), COALESCE(SUM(amount), 0)
    INTO v_tot_count, v_tot_sum
    FROM public.transactions
    WHERE date BETWEEN '2026-08-01' AND '2026-08-31'
      AND payment_mode = 'Invoice Total';

    IF v_sales_sum <> 634750 OR v_sales_count <> 411 OR v_sales_inv_count <> 303 THEN
        RAISE EXCEPTION 'ABORTED: Post-cleanup Sales check failed (rows=%, invs=%, sum=%). Expected (411, 303, 634750).',
            v_sales_count, v_sales_inv_count, v_sales_sum;
    END IF;

    IF v_tot_sum <> 634750 OR v_tot_count <> 303 THEN
        RAISE EXCEPTION 'ABORTED: Post-cleanup Invoice Total check failed (rows=%, sum=%). Expected (303, 634750).',
            v_tot_count, v_tot_sum;
    END IF;

    RAISE NOTICE 'SUCCESS: Deleted % rows. Aug 2026 Sales = ₹% (% rows, % invoices); Invoice Totals = ₹% (% rows).',
        v_deleted_count, v_sales_sum, v_sales_count, v_sales_inv_count, v_tot_sum, v_tot_count;
END $$;

COMMIT;
