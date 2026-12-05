-- 202612050006_storage_buckets_policies.sql
-- Separated public CMS media bucket and private CRM document bucket (audits, quotations, proposals).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'cms-public-media',
    'cms-public-media',
    true,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
  ),
  (
    'crm-private-docs',
    'crm-private-docs',
    false,
    20971520,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Public read ONLY on cms-public-media
CREATE POLICY storage_cms_public_read ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'cms-public-media');

-- Authenticated CMS editors/publishers/super_admin can upload/manage cms-public-media
CREATE POLICY storage_cms_staff_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'cms-public-media'
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.organization_members om ON om.organization_id = ur.organization_id AND om.user_id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND om.active = true
        AND ur.role IN ('super_admin', 'content_editor', 'publisher')
    )
  );

CREATE POLICY storage_cms_staff_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'cms-public-media'
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.organization_members om ON om.organization_id = ur.organization_id AND om.user_id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND om.active = true
        AND ur.role IN ('super_admin', 'publisher')
    )
  );

-- Private CRM documents (audit reports, quotations, proposals): NO anon access, authorized staff only
CREATE POLICY storage_crm_private_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'crm-private-docs'
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.organization_members om ON om.organization_id = ur.organization_id AND om.user_id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND om.active = true
        AND ur.role IN ('super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management')
    )
  );

CREATE POLICY storage_crm_private_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'crm-private-docs'
    AND EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.organization_members om ON om.organization_id = ur.organization_id AND om.user_id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND om.active = true
        AND ur.role IN ('super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator')
    )
  );
