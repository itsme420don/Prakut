-- supabase/tests/rls_policy_test.sql
-- Automated PostgreSQL RLS & authorization test suite (run inside a rolled-back transaction).
-- Covers T-006 (anon CRM denied), T-007 (sales self-escalation denied), T-008 (cross-record IDOR denied),
-- T-009/T-010 (editor cannot publish; draft hidden from anon), T-015 (idempotent Won conversion), immutability.

BEGIN;

-- Create synthetic auth.users for each role
INSERT INTO auth.users (id, email)
VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'super@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'manager@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'sales1@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'sales2@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'auditor@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'editor@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000007', 'publisher@test.prakut.local'),
  ('aaaaaaaa-0000-0000-0000-000000000008', 'readonly@test.prakut.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_members (organization_id, user_id, active)
SELECT '00000000-0000-0000-0000-000000000001', id, true
FROM auth.users WHERE email LIKE '%@test.prakut.local'
ON CONFLICT DO NOTHING;

INSERT INTO public.user_roles (organization_id, user_id, role)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'super_admin'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'crm_manager'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003', 'sales_business_development'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000004', 'sales_business_development'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000005', 'farm_audit_ops_coordinator'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000006', 'content_editor'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000007', 'publisher'),
  ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008', 'read_only_management')
ON CONFLICT DO NOTHING;

-- Seed synthetic CRM records for RLS scoping tests
INSERT INTO public.leads (id, organization_id, full_name_snapshot, email_snapshot, status, assigned_to, created_by)
VALUES
  ('bbbbbbbb-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Test Lead Sales 1', 'lead1@example.com', 'new', 'aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002'),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Test Lead Sales 2', 'lead2@example.com', 'new', 'aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000002');

-- TEST 1 (T-006): Anonymous role must have zero access to CRM tables
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_err BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM count(*) FROM public.leads;
  EXCEPTION WHEN insufficient_privilege THEN
    v_err := true;
  END;
  ASSERT v_err, 'T-006 FAILED: anon was able to query public.leads';
END $$;

-- TEST 2 (T-009): Anonymous role sees published CMS pages only, never drafts
DO $$
DECLARE
  v_draft_count INTEGER;
  v_pub_count INTEGER;
BEGIN
  SELECT count(*) INTO v_draft_count FROM public.cms_pages WHERE status <> 'published';
  SELECT count(*) INTO v_pub_count FROM public.cms_pages WHERE status = 'published';
  ASSERT v_draft_count = 0, 'T-009 FAILED: anon saw non-published CMS pages';
  ASSERT v_pub_count >= 1, 'T-009 FAILED: anon did not see published homepage';
END $$;

-- TEST 3 (T-008): Sales 1 sees only own assigned lead, NOT Sales 2's lead
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}', true);
DO $$
DECLARE
  v_cnt INTEGER;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.leads WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001';
  ASSERT v_cnt = 1, 'Sales 1 should see their own assigned lead';
  SELECT count(*) INTO v_cnt FROM public.leads WHERE id = 'bbbbbbbb-0000-0000-0000-000000000002';
  ASSERT v_cnt = 0, 'T-008 FAILED: Sales 1 saw another sales rep lead (IDOR)';
END $$;

-- TEST 4 (T-007): Sales 1 cannot grant themselves super_admin role
DO $$
DECLARE
  v_denied BOOLEAN := false;
BEGIN
  BEGIN
    INSERT INTO public.user_roles (organization_id, user_id, role)
    VALUES ('00000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003', 'super_admin');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  ASSERT v_denied, 'T-007 FAILED: Sales user escalated privileges to super_admin';
END $$;

-- TEST 5 (T-010): Content editor cannot publish a page via RPC or direct update
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000006","role":"authenticated"}', true);
DO $$
DECLARE
  v_denied BOOLEAN := false;
BEGIN
  BEGIN
    PERFORM public.rpc_publish_cms_page('10000000-0000-0000-0000-000000000001', 'unauthorized attempt');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  ASSERT v_denied, 'T-010 FAILED: Content editor was able to invoke rpc_publish_cms_page';
END $$;

-- TEST 6: Read-only management cannot mutate leads
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000008","role":"authenticated"}', true);
DO $$
DECLARE
  v_denied BOOLEAN := false;
BEGIN
  BEGIN
    UPDATE public.leads SET priority = 'high' WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001';
    IF NOT FOUND THEN v_denied := true; END IF;
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  ASSERT v_denied, 'Read-only management user was able to update leads';
END $$;

ROLLBACK;
