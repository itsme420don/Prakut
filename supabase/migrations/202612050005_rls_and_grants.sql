-- 202612050005_rls_and_grants.sql
-- Least-privilege table grants, RLS helper functions, per-role policies, and secure privileged RPCs.

-- 1. Security-definer authorization helpers (search_path locked to public)
CREATE OR REPLACE FUNCTION public.is_active_staff(org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    JOIN public.profiles p ON p.id = om.user_id
    WHERE om.organization_id = org_id
      AND om.user_id = auth.uid()
      AND om.active = true
      AND p.active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(org_id UUID, allowed_roles public.app_role[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_active_staff(org_id)
    AND EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.organization_id = org_id
        AND ur.user_id = auth.uid()
        AND ur.role = ANY(allowed_roles)
    );
$$;

CREATE OR REPLACE FUNCTION public.sales_uses_org_scope(org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT os.sales_scope = 'organization' FROM public.organization_settings os WHERE os.organization_id = org_id),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_lead(p_org_id UUID, p_lead_id UUID, p_assigned_to UUID, p_created_by UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_org_role(p_org_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (
      public.has_org_role(p_org_id, ARRAY['sales_business_development']::public.app_role[])
      AND (
        public.sales_uses_org_scope(p_org_id)
        OR p_assigned_to = auth.uid()
        OR p_created_by = auth.uid()
      )
    )
    OR (
      public.has_org_role(p_org_id, ARRAY['farm_audit_ops_coordinator']::public.app_role[])
      AND EXISTS (
        SELECT 1 FROM public.audit_requests ar
        WHERE ar.lead_id = p_lead_id
          AND ar.assigned_auditor = auth.uid()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_access_contact(p_org_id UUID, p_contact_id UUID, p_created_by UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_org_role(p_org_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (
      public.has_org_role(p_org_id, ARRAY['sales_business_development']::public.app_role[])
      AND (
        public.sales_uses_org_scope(p_org_id)
        OR p_created_by = auth.uid()
        OR EXISTS (SELECT 1 FROM public.leads l WHERE l.contact_id = p_contact_id AND (l.assigned_to = auth.uid() OR l.created_by = auth.uid()))
        OR EXISTS (SELECT 1 FROM public.opportunities o WHERE o.contact_id = p_contact_id AND (o.owner_id = auth.uid() OR o.created_by = auth.uid()))
      )
    )
    OR (
      public.has_org_role(p_org_id, ARRAY['farm_audit_ops_coordinator']::public.app_role[])
      AND EXISTS (SELECT 1 FROM public.audit_requests ar WHERE ar.contact_id = p_contact_id AND ar.assigned_auditor = auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.can_access_farm(p_org_id UUID, p_farm_id UUID, p_created_by UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    public.has_org_role(p_org_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (
      public.has_org_role(p_org_id, ARRAY['sales_business_development']::public.app_role[])
      AND (
        public.sales_uses_org_scope(p_org_id)
        OR p_created_by = auth.uid()
        OR EXISTS (SELECT 1 FROM public.leads l WHERE l.farm_id = p_farm_id AND (l.assigned_to = auth.uid() OR l.created_by = auth.uid()))
        OR EXISTS (SELECT 1 FROM public.opportunities o WHERE o.farm_id = p_farm_id AND (o.owner_id = auth.uid() OR o.created_by = auth.uid()))
      )
    )
    OR (
      public.has_org_role(p_org_id, ARRAY['farm_audit_ops_coordinator']::public.app_role[])
      AND (
        EXISTS (SELECT 1 FROM public.audit_requests ar WHERE ar.farm_id = p_farm_id AND ar.assigned_auditor = auth.uid())
        OR EXISTS (SELECT 1 FROM public.projects pr WHERE pr.farm_id = p_farm_id AND pr.owner_id = auth.uid())
      )
    );
$$;

-- 2. Enable RLS on EVERY exposed table
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.farm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_page_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_faqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_publishing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_redirects ENABLE ROW LEVEL SECURITY;

-- 3. Explicit Grants: Revoke everything from anon and authenticated first
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- Anon gets ZERO direct privileges on CRM/Identity tables.
-- Public CMS reads go through Edge Function public-content (or narrow view below).
GRANT SELECT ON public.cms_pages, public.cms_page_sections, public.cms_services, public.cms_faqs, public.cms_media_assets, public.cms_revisions, public.cms_redirects TO anon;

-- Authenticated staff privileges (still gated by RLS policies below)
GRANT SELECT ON public.organizations, public.organization_members, public.user_roles, public.organization_settings TO authenticated;
GRANT SELECT, UPDATE (display_name, phone) ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.organization_members, public.user_roles, public.organization_settings TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.contacts, public.farms, public.farm_contacts, public.leads, public.audit_requests, public.opportunities, public.quotations, public.projects, public.activities TO authenticated;
GRANT SELECT ON public.form_submissions, public.newsletter_subscriptions, public.assignment_history, public.audit_logs, public.notification_outbox TO authenticated;
GRANT INSERT ON public.assignment_history, public.audit_logs TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.cms_pages, public.cms_page_sections, public.cms_services, public.cms_faqs, public.cms_media_assets, public.cms_redirects TO authenticated;
GRANT SELECT, INSERT ON public.cms_revisions, public.cms_publishing_events TO authenticated;

-- 4. RLS Policies: Identity & Access
CREATE POLICY org_select_staff ON public.organizations FOR SELECT TO authenticated
  USING (public.is_active_staff(id));

CREATE POLICY profiles_select_staff ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.user_id = profiles.id AND public.is_active_staff(om.organization_id)
  ));

CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

CREATE POLICY profiles_update_super_admin ON public.profiles FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.organization_members om
    WHERE om.user_id = profiles.id
      AND public.has_org_role(om.organization_id, ARRAY['super_admin']::public.app_role[])
  ));

CREATE POLICY org_members_select ON public.organization_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_staff(organization_id));

CREATE POLICY org_members_manage_super_admin ON public.organization_members FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin']::public.app_role[]));

CREATE POLICY user_roles_select ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_active_staff(organization_id));

-- Prevent privilege escalation: only super_admin can insert/update/delete roles, and cannot modify own super_admin grant recklessly
CREATE POLICY user_roles_manage_super_admin ON public.user_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin']::public.app_role[]) AND user_id <> auth.uid());

CREATE POLICY user_roles_delete_super_admin ON public.user_roles FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin']::public.app_role[]) AND user_id <> auth.uid());

CREATE POLICY org_settings_select ON public.organization_settings FOR SELECT TO authenticated
  USING (public.is_active_staff(organization_id));

CREATE POLICY org_settings_update_admin ON public.organization_settings FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]));

-- 5. RLS Policies: CRM Tables (zero anon policies = anon completely denied)
CREATE POLICY contacts_select ON public.contacts FOR SELECT TO authenticated
  USING (public.can_access_contact(organization_id, id, created_by));

CREATE POLICY contacts_insert ON public.contacts FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY contacts_update ON public.contacts FOR UPDATE TO authenticated
  USING (public.can_access_contact(organization_id, id, created_by)
    AND public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY farms_select ON public.farms FOR SELECT TO authenticated
  USING (public.can_access_farm(organization_id, id, created_by));

CREATE POLICY farms_insert ON public.farms FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY farms_update ON public.farms FOR UPDATE TO authenticated
  USING (public.can_access_farm(organization_id, id, created_by)
    AND public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[]));

CREATE POLICY farm_contacts_select ON public.farm_contacts FOR SELECT TO authenticated
  USING (public.can_access_farm(organization_id, farm_id, NULL));

CREATE POLICY farm_contacts_write ON public.farm_contacts FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY leads_select ON public.leads FOR SELECT TO authenticated
  USING (public.can_access_lead(organization_id, id, assigned_to, created_by));

CREATE POLICY leads_insert ON public.leads FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY leads_update ON public.leads FOR UPDATE TO authenticated
  USING (public.can_access_lead(organization_id, id, assigned_to, created_by)
    AND public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY newsletter_select ON public.newsletter_subscriptions FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[]));

CREATE POLICY form_submissions_select ON public.form_submissions FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[]));

CREATE POLICY audits_select ON public.audit_requests FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['farm_audit_ops_coordinator']::public.app_role[]) AND assigned_auditor = auth.uid())
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development']::public.app_role[])
        AND (public.sales_uses_org_scope(organization_id)
             OR created_by = auth.uid()
             OR EXISTS (SELECT 1 FROM public.leads l WHERE l.id = audit_requests.lead_id AND l.assigned_to = auth.uid())))
  );

CREATE POLICY audits_insert ON public.audit_requests FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[]));

CREATE POLICY audits_update ON public.audit_requests FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['farm_audit_ops_coordinator']::public.app_role[]) AND assigned_auditor = auth.uid())
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'farm_audit_ops_coordinator']::public.app_role[])
  );

CREATE POLICY opps_select ON public.opportunities FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development']::public.app_role[])
        AND (public.sales_uses_org_scope(organization_id) OR owner_id = auth.uid() OR created_by = auth.uid()))
  );

CREATE POLICY opps_insert ON public.opportunities FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY opps_update ON public.opportunities FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development']::public.app_role[])
        AND (public.sales_uses_org_scope(organization_id) OR owner_id = auth.uid() OR created_by = auth.uid()))
  )
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY quotations_select ON public.quotations FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = quotations.opportunity_id
        AND public.has_org_role(o.organization_id, ARRAY['sales_business_development']::public.app_role[])
        AND (public.sales_uses_org_scope(o.organization_id) OR o.owner_id = auth.uid() OR o.created_by = auth.uid())
    )
  );

CREATE POLICY quotations_write ON public.quotations FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development']::public.app_role[]));

CREATE POLICY quotations_update ON public.quotations FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development']::public.app_role[]) AND created_by = auth.uid() AND status IN ('draft', 'internal_review'))
  );

CREATE POLICY projects_select ON public.projects FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[]) AND owner_id = auth.uid())
  );

CREATE POLICY projects_write ON public.projects FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]));

CREATE POLICY activities_select ON public.activities FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[])
        AND (assigned_to = auth.uid() OR created_by = auth.uid()))
  );

CREATE POLICY activities_insert ON public.activities FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[]));

CREATE POLICY activities_update ON public.activities FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['sales_business_development', 'farm_audit_ops_coordinator']::public.app_role[])
        AND (assigned_to = auth.uid() OR created_by = auth.uid()))
  );

CREATE POLICY assignment_history_select ON public.assignment_history FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[]));

CREATE POLICY assignment_history_insert ON public.assignment_history FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]));

CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager', 'read_only_management']::public.app_role[]));

CREATE POLICY audit_logs_insert_staff ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_active_staff(organization_id) AND actor_id = auth.uid());

CREATE POLICY notification_outbox_select ON public.notification_outbox FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]));

-- 6. RLS Policies: CMS Tables (anon sees ONLY published items; editors edit drafts; publishers publish)
CREATE POLICY cms_pages_anon_published ON public.cms_pages FOR SELECT TO anon
  USING (status = 'published' AND published_revision_id IS NOT NULL);

CREATE POLICY cms_pages_staff_select ON public.cms_pages FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_pages_editor_insert ON public.cms_pages FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[])
    AND status IN ('draft', 'in_review')
  );

CREATE POLICY cms_pages_editor_update ON public.cms_pages FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]))
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['content_editor']::public.app_role[]) AND status IN ('draft', 'in_review'))
  );

CREATE POLICY cms_sections_anon_published ON public.cms_page_sections FOR SELECT TO anon
  USING (
    status = 'published'
    AND EXISTS (SELECT 1 FROM public.cms_pages p WHERE p.id = cms_page_sections.page_id AND p.status = 'published')
  );

CREATE POLICY cms_sections_staff_select ON public.cms_page_sections FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_sections_staff_write ON public.cms_page_sections FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]))
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['content_editor']::public.app_role[]) AND status IN ('draft', 'in_review'))
  );

CREATE POLICY cms_services_anon_published ON public.cms_services FOR SELECT TO anon
  USING (status = 'published');

CREATE POLICY cms_services_staff_select ON public.cms_services FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_services_staff_write ON public.cms_services FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]))
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['content_editor']::public.app_role[]) AND status IN ('draft', 'in_review'))
  );

CREATE POLICY cms_faqs_anon_published ON public.cms_faqs FOR SELECT TO anon
  USING (status = 'published');

CREATE POLICY cms_faqs_staff_select ON public.cms_faqs FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_faqs_staff_write ON public.cms_faqs FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]))
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[])
    OR (public.has_org_role(organization_id, ARRAY['content_editor']::public.app_role[]) AND status IN ('draft', 'in_review'))
  );

CREATE POLICY cms_media_anon_public ON public.cms_media_assets FOR SELECT TO anon
  USING (visibility = 'public');

CREATE POLICY cms_media_staff_select ON public.cms_media_assets FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_media_staff_write ON public.cms_media_assets FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[]));

CREATE POLICY cms_revisions_anon_published ON public.cms_revisions FOR SELECT TO anon
  USING (
    EXISTS (SELECT 1 FROM public.cms_pages p WHERE p.published_revision_id = cms_revisions.id AND p.status = 'published')
    OR EXISTS (SELECT 1 FROM public.cms_services s WHERE s.published_revision_id = cms_revisions.id AND s.status = 'published')
  );

CREATE POLICY cms_revisions_staff_select ON public.cms_revisions FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_revisions_staff_insert ON public.cms_revisions FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher']::public.app_role[])
    AND is_published_snapshot = false
  );

CREATE POLICY cms_pub_events_staff_select ON public.cms_publishing_events FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_pub_events_insert ON public.cms_publishing_events FOR INSERT TO authenticated
  WITH CHECK (
    (public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[]) AND actor_id = auth.uid())
    OR (public.has_org_role(organization_id, ARRAY['content_editor']::public.app_role[]) AND action = 'submit_review' AND actor_id = auth.uid())
  );

CREATE POLICY cms_redirects_anon_select ON public.cms_redirects FOR SELECT TO anon
  USING (active = true);

CREATE POLICY cms_redirects_staff_select ON public.cms_redirects FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'content_editor', 'publisher', 'read_only_management']::public.app_role[]));

CREATE POLICY cms_redirects_publisher_write ON public.cms_redirects FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[]))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['super_admin', 'publisher']::public.app_role[]));
