-- 202612050007_rpc_workflows.sql
-- Atomic, role-checked PostgreSQL RPCs for privileged CRM and CMS workflows.

CREATE OR REPLACE FUNCTION public.rpc_assign_lead(
  p_lead_id UUID,
  p_new_owner_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lead public.leads%ROWTYPE;
  v_actor UUID := auth.uid();
  v_corr UUID := gen_random_uuid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_lead FROM public.leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_org_role(v_lead.organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]) THEN
    RAISE EXCEPTION 'Only Super Admin or CRM Manager can assign leads.' USING ERRCODE = '42501';
  END IF;

  IF p_new_owner_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.organization_members om
    JOIN public.profiles pr ON pr.id = om.user_id
    WHERE om.organization_id = v_lead.organization_id
      AND om.user_id = p_new_owner_id
      AND om.active = true
      AND pr.active = true
  ) THEN
    RAISE EXCEPTION 'Target assignee is not an active staff member of this organization.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.leads SET assigned_to = p_new_owner_id WHERE id = p_lead_id;

  INSERT INTO public.assignment_history (organization_id, entity_type, entity_id, old_user_id, new_user_id, changed_by, reason)
  VALUES (v_lead.organization_id, 'lead', p_lead_id, v_lead.assigned_to, p_new_owner_id, v_actor, p_reason);

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, before_data_redacted, after_data_redacted, correlation_id)
  VALUES (
    v_lead.organization_id, v_actor, 'ASSIGN_LEAD', 'lead', p_lead_id,
    jsonb_build_object('assigned_to', v_lead.assigned_to),
    jsonb_build_object('assigned_to', p_new_owner_id, 'reason', p_reason),
    v_corr
  );

  IF p_new_owner_id IS NOT NULL THEN
    INSERT INTO public.notification_outbox (organization_id, event_type, entity_type, entity_id, recipient, channel, payload_redacted, status, correlation_id)
    SELECT
      v_lead.organization_id,
      'LEAD_ASSIGNED',
      'lead',
      p_lead_id,
      pr.email,
      'email',
      jsonb_build_object('lead_number', v_lead.lead_number, 'service_interest', v_lead.service_interest),
      'pending',
      v_corr
    FROM public.profiles pr
    WHERE pr.id = p_new_owner_id;
  END IF;

  RETURN jsonb_build_object('lead_id', p_lead_id, 'assigned_to', p_new_owner_id, 'correlation_id', v_corr);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_convert_won_opportunity(
  p_opportunity_id UUID,
  p_project_name TEXT DEFAULT NULL,
  p_service_scope TEXT DEFAULT NULL,
  p_start_date DATE DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp public.opportunities%ROWTYPE;
  v_existing public.projects%ROWTYPE;
  v_project public.projects%ROWTYPE;
  v_actor UUID := auth.uid();
  v_corr UUID := gen_random_uuid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_opp FROM public.opportunities WHERE id = p_opportunity_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Opportunity not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_org_role(v_opp.organization_id, ARRAY['super_admin', 'crm_manager']::public.app_role[]) THEN
    RAISE EXCEPTION 'Only Super Admin or CRM Manager can convert Won opportunities.' USING ERRCODE = '42501';
  END IF;

  -- Idempotency check: if already converted, return existing project without creating duplicate
  SELECT * INTO v_existing FROM public.projects WHERE opportunity_id = p_opportunity_id;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'already_converted', true,
      'project', to_jsonb(v_existing),
      'correlation_id', v_corr
    );
  END IF;

  IF v_opp.stage <> 'won' THEN
    IF v_opp.stage = 'lost' THEN
      RAISE EXCEPTION 'Cannot convert a lost opportunity without reopening it first.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.opportunities
    SET stage = 'won', won_at = COALESCE(won_at, now()), probability = 100
    WHERE id = p_opportunity_id;
  END IF;

  INSERT INTO public.projects (
    organization_id, name, opportunity_id, contact_id, farm_id, service_scope, status, start_date, owner_id, created_by
  )
  VALUES (
    v_opp.organization_id,
    COALESCE(NULLIF(trim(p_project_name), ''), v_opp.name),
    v_opp.id,
    v_opp.contact_id,
    v_opp.farm_id,
    COALESCE(NULLIF(trim(p_service_scope), ''), v_opp.service_type),
    'onboarding',
    COALESCE(p_start_date, CURRENT_DATE),
    COALESCE(v_opp.owner_id, v_actor),
    v_actor
  )
  RETURNING * INTO v_project;

  IF v_opp.lead_id IS NOT NULL THEN
    UPDATE public.leads
    SET status = 'converted'
    WHERE id = v_opp.lead_id AND status = 'qualified';
  END IF;

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after_data_redacted, correlation_id)
  VALUES (
    v_opp.organization_id, v_actor, 'CONVERT_OPPORTUNITY_WON', 'project', v_project.id,
    jsonb_build_object('opportunity_id', v_opp.id, 'project_number', v_project.project_number),
    v_corr
  );

  RETURN jsonb_build_object(
    'already_converted', false,
    'project', to_jsonb(v_project),
    'correlation_id', v_corr
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_publish_cms_page(
  p_page_id UUID,
  p_change_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_page public.cms_pages%ROWTYPE;
  v_next_rev INTEGER;
  v_rev_id UUID;
  v_snapshot JSONB;
  v_actor UUID := auth.uid();
  v_corr UUID := gen_random_uuid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_page FROM public.cms_pages WHERE id = p_page_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CMS page not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_org_role(v_page.organization_id, ARRAY['super_admin', 'publisher']::public.app_role[]) THEN
    RAISE EXCEPTION 'Only Super Admin or Publisher can publish CMS content.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(revision_number), 0) + 1
  INTO v_next_rev
  FROM public.cms_revisions
  WHERE content_type = 'page' AND content_id = p_page_id;

  v_snapshot := jsonb_build_object(
    'slug', v_page.slug,
    'route_path', v_page.route_path,
    'title', v_page.title,
    'seo_title', v_page.seo_title,
    'meta_description', v_page.meta_description,
    'canonical_url', v_page.canonical_url,
    'og_title', v_page.og_title,
    'og_description', v_page.og_description,
    'og_image_id', v_page.og_image_id,
    'sections', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'section_key', s.section_key,
        'section_type', s.section_type,
        'sort_order', s.sort_order,
        'content_json', s.content_json
      ) ORDER BY s.sort_order)
      FROM public.cms_page_sections s
      WHERE s.page_id = p_page_id AND s.status <> 'archived'
    ), '[]'::jsonb)
  );

  INSERT INTO public.cms_revisions (
    organization_id, content_type, content_id, revision_number, snapshot_json, change_note, is_published_snapshot, created_by
  )
  VALUES (
    v_page.organization_id, 'page', p_page_id, v_next_rev, v_snapshot, p_change_note, true, v_actor
  )
  RETURNING id INTO v_rev_id;

  UPDATE public.cms_page_sections
  SET status = 'published', updated_by = v_actor
  WHERE page_id = p_page_id AND status <> 'archived';

  UPDATE public.cms_pages
  SET status = 'published',
      published_revision_id = v_rev_id,
      published_at = now(),
      updated_by = v_actor
  WHERE id = p_page_id;

  INSERT INTO public.cms_publishing_events (organization_id, content_type, content_id, revision_id, action, reason, actor_id)
  VALUES (v_page.organization_id, 'page', p_page_id, v_rev_id, 'publish', p_change_note, v_actor);

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after_data_redacted, correlation_id)
  VALUES (v_page.organization_id, v_actor, 'CMS_PUBLISH_PAGE', 'cms_page', p_page_id,
    jsonb_build_object('slug', v_page.slug, 'revision_number', v_next_rev, 'revision_id', v_rev_id), v_corr);

  RETURN jsonb_build_object('page_id', p_page_id, 'revision_id', v_rev_id, 'revision_number', v_next_rev);
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_unpublish_cms_page(
  p_page_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_page public.cms_pages%ROWTYPE;
  v_actor UUID := auth.uid();
  v_corr UUID := gen_random_uuid();
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_page FROM public.cms_pages WHERE id = p_page_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CMS page not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_org_role(v_page.organization_id, ARRAY['super_admin', 'publisher']::public.app_role[]) THEN
    RAISE EXCEPTION 'Only Super Admin or Publisher can unpublish CMS content.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.cms_pages
  SET status = 'archived',
      published_revision_id = NULL,
      updated_by = v_actor
  WHERE id = p_page_id;

  INSERT INTO public.cms_publishing_events (organization_id, content_type, content_id, revision_id, action, reason, actor_id)
  VALUES (v_page.organization_id, 'page', p_page_id, v_page.published_revision_id, 'unpublish', p_reason, v_actor);

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after_data_redacted, correlation_id)
  VALUES (v_page.organization_id, v_actor, 'CMS_UNPUBLISH_PAGE', 'cms_page', p_page_id,
    jsonb_build_object('slug', v_page.slug, 'reason', p_reason), v_corr);

  RETURN jsonb_build_object('page_id', p_page_id, 'status', 'archived');
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_restore_cms_revision(
  p_page_id UUID,
  p_revision_id UUID,
  p_change_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_page public.cms_pages%ROWTYPE;
  v_rev public.cms_revisions%ROWTYPE;
  v_next_rev INTEGER;
  v_new_rev_id UUID;
  v_actor UUID := auth.uid();
  v_corr UUID := gen_random_uuid();
  v_sec JSONB;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_page FROM public.cms_pages WHERE id = p_page_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CMS page not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.has_org_role(v_page.organization_id, ARRAY['super_admin', 'publisher', 'content_editor']::public.app_role[]) THEN
    RAISE EXCEPTION 'Insufficient permissions to restore revision.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_rev FROM public.cms_revisions WHERE id = p_revision_id AND content_type = 'page' AND content_id = p_page_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Revision not found for this page.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.cms_pages
  SET title = COALESCE(v_rev.snapshot_json ->> 'title', v_page.title),
      seo_title = v_rev.snapshot_json ->> 'seo_title',
      meta_description = v_rev.snapshot_json ->> 'meta_description',
      canonical_url = v_rev.snapshot_json ->> 'canonical_url',
      og_title = v_rev.snapshot_json ->> 'og_title',
      og_description = v_rev.snapshot_json ->> 'og_description',
      status = 'draft',
      updated_by = v_actor
  WHERE id = p_page_id;

  IF jsonb_typeof(v_rev.snapshot_json -> 'sections') = 'array' THEN
    FOR v_sec IN SELECT * FROM jsonb_array_elements(v_rev.snapshot_json -> 'sections')
    LOOP
      INSERT INTO public.cms_page_sections (organization_id, page_id, section_key, section_type, sort_order, content_json, status, created_by, updated_by)
      VALUES (
        v_page.organization_id,
        p_page_id,
        v_sec ->> 'section_key',
        v_sec ->> 'section_type',
        COALESCE((v_sec ->> 'sort_order')::INTEGER, 0),
        COALESCE(v_sec -> 'content_json', '{}'::jsonb),
        'draft',
        v_actor,
        v_actor
      )
      ON CONFLICT (page_id, section_key) DO UPDATE
      SET section_type = EXCLUDED.section_type,
          sort_order = EXCLUDED.sort_order,
          content_json = EXCLUDED.content_json,
          status = 'draft',
          updated_by = v_actor;
    END LOOP;
  END IF;

  SELECT COALESCE(MAX(revision_number), 0) + 1 INTO v_next_rev
  FROM public.cms_revisions
  WHERE content_type = 'page' AND content_id = p_page_id;

  INSERT INTO public.cms_revisions (
    organization_id, content_type, content_id, revision_number, snapshot_json, change_note, is_published_snapshot, created_by
  )
  VALUES (
    v_page.organization_id,
    'page',
    p_page_id,
    v_next_rev,
    v_rev.snapshot_json,
    COALESCE(NULLIF(trim(p_change_note), ''), format('Restored from revision #%s', v_rev.revision_number)),
    false,
    v_actor
  )
  RETURNING id INTO v_new_rev_id;

  INSERT INTO public.cms_publishing_events (organization_id, content_type, content_id, revision_id, action, reason, actor_id)
  VALUES (v_page.organization_id, 'page', p_page_id, v_new_rev_id, 'restore', p_change_note, v_actor);

  INSERT INTO public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, after_data_redacted, correlation_id)
  VALUES (v_page.organization_id, v_actor, 'CMS_RESTORE_REVISION', 'cms_page', p_page_id,
    jsonb_build_object('restored_from_revision_id', p_revision_id, 'new_revision_id', v_new_rev_id, 'new_revision_number', v_next_rev), v_corr);

  RETURN jsonb_build_object('page_id', p_page_id, 'new_revision_id', v_new_rev_id, 'revision_number', v_next_rev, 'status', 'draft');
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_assign_lead(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_convert_won_opportunity(UUID, TEXT, TEXT, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_publish_cms_page(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_unpublish_cms_page(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_restore_cms_revision(UUID, UUID, TEXT) TO authenticated;
