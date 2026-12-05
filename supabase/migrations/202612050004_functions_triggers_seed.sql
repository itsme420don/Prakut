-- 202612050004_functions_triggers_seed.sql
-- Triggers, state-machine enforcement, immutability guards, and non-sensitive baseline seed data.

-- 1. Automatic updated_at timestamp maintenance
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'organizations', 'profiles', 'organization_settings',
    'contacts', 'farms', 'leads', 'audit_requests',
    'opportunities', 'quotations', 'projects', 'activities',
    'notification_outbox', 'cms_media_assets', 'cms_pages',
    'cms_page_sections', 'cms_services', 'cms_faqs'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', tbl, tbl);
  END LOOP;
END
$$;

-- 2. Auto-create profile when a staff user is invited/created in auth.users
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, email, active)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''), split_part(COALESCE(NEW.email, 'staff'), '@', 1)),
    lower(COALESCE(NEW.email, '')),
    true
  )
  ON CONFLICT (id) DO UPDATE
    SET email = lower(EXCLUDED.email);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 3. Immutability guards on audit_logs and cms_revisions
CREATE OR REPLACE FUNCTION public.prevent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable; % is not permitted.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

DROP TRIGGER IF EXISTS trg_cms_revisions_immutable ON public.cms_revisions;
CREATE TRIGGER trg_cms_revisions_immutable
  BEFORE UPDATE OR DELETE ON public.cms_revisions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- 4. CRM State Machine Validation Triggers
CREATE OR REPLACE FUNCTION public.validate_lead_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  allowed BOOLEAN := false;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    allowed := CASE OLD.status
      WHEN 'new' THEN NEW.status IN ('attempting_contact', 'contacted', 'qualified', 'nurture', 'disqualified', 'closed_lost')
      WHEN 'attempting_contact' THEN NEW.status IN ('contacted', 'qualified', 'nurture', 'disqualified', 'closed_lost')
      WHEN 'contacted' THEN NEW.status IN ('qualified', 'nurture', 'disqualified', 'closed_lost')
      WHEN 'qualified' THEN NEW.status IN ('converted', 'nurture', 'disqualified', 'closed_lost')
      WHEN 'nurture' THEN NEW.status IN ('attempting_contact', 'contacted', 'qualified', 'disqualified', 'closed_lost')
      WHEN 'converted' THEN false
      WHEN 'disqualified' THEN NEW.status IN ('nurture', 'attempting_contact')
      WHEN 'closed_lost' THEN NEW.status IN ('nurture', 'attempting_contact')
      ELSE false
    END;

    IF NOT allowed THEN
      RAISE EXCEPTION 'Invalid lead status transition from % to %.', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.status IN ('disqualified', 'closed_lost') AND length(trim(COALESCE(NEW.closed_reason, ''))) = 0 THEN
    RAISE EXCEPTION 'A closed_reason is required when setting lead status to %.', NEW.status
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leads_validate_transition ON public.leads;
CREATE TRIGGER trg_leads_validate_transition
  BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.validate_lead_transition();

CREATE OR REPLACE FUNCTION public.validate_audit_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  allowed BOOLEAN := false;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    allowed := CASE OLD.status
      WHEN 'requested' THEN NEW.status IN ('contact_pending', 'scheduled', 'cancelled')
      WHEN 'contact_pending' THEN NEW.status IN ('scheduled', 'cancelled')
      WHEN 'scheduled' THEN NEW.status IN ('contact_pending', 'in_progress', 'cancelled')
      WHEN 'in_progress' THEN NEW.status IN ('report_pending', 'completed', 'cancelled')
      WHEN 'report_pending' THEN NEW.status IN ('completed', 'cancelled')
      WHEN 'completed' THEN (length(trim(COALESCE(NEW.reopen_reason, ''))) > 0 AND NEW.status IN ('report_pending', 'in_progress'))
      WHEN 'cancelled' THEN (length(trim(COALESCE(NEW.reopen_reason, ''))) > 0 AND NEW.status IN ('requested', 'contact_pending'))
      ELSE false
    END;

    IF NOT allowed THEN
      RAISE EXCEPTION 'Invalid audit status transition from % to %.', OLD.status, NEW.status
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NEW.status = 'scheduled' AND NEW.appointment_at IS NULL THEN
    RAISE EXCEPTION 'appointment_at is required when audit status is scheduled.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_requests_validate_transition ON public.audit_requests;
CREATE TRIGGER trg_audit_requests_validate_transition
  BEFORE UPDATE ON public.audit_requests
  FOR EACH ROW EXECUTE FUNCTION public.validate_audit_transition();

CREATE OR REPLACE FUNCTION public.validate_opportunity_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  is_privileged BOOLEAN := false;
BEGIN
  IF NEW.stage IS DISTINCT FROM OLD.stage THEN
    IF OLD.stage IN ('won', 'lost') THEN
      -- Terminal stage reopen requires privileged user (super_admin or crm_manager, or service_role where auth.uid() is null)
      IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1 FROM public.user_roles ur
          WHERE ur.organization_id = OLD.organization_id
            AND ur.user_id = auth.uid()
            AND ur.role IN ('super_admin', 'crm_manager')
        ) INTO is_privileged;

        IF NOT is_privileged THEN
          RAISE EXCEPTION 'Only Super Admin or CRM Manager can reopen a terminal % opportunity.', OLD.stage
            USING ERRCODE = '42501';
        END IF;
      END IF;

      IF length(trim(COALESCE(NEW.reopen_reason, ''))) = 0 THEN
        RAISE EXCEPTION 'reopen_reason is required to reopen a % opportunity.', OLD.stage
          USING ERRCODE = '22023';
      END IF;
    END IF;

    IF NEW.stage = 'lost' AND length(trim(COALESCE(NEW.loss_reason, ''))) = 0 THEN
      RAISE EXCEPTION 'loss_reason is required when marking an opportunity as lost.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.stage = 'won' THEN
      NEW.won_at := COALESCE(NEW.won_at, now());
      NEW.probability := 100;
    ELSIF NEW.stage = 'lost' THEN
      NEW.lost_at := COALESCE(NEW.lost_at, now());
      NEW.probability := 0;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_opportunities_validate_transition ON public.opportunities;
CREATE TRIGGER trg_opportunities_validate_transition
  BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.validate_opportunity_transition();

-- 5. Redirect loop prevention trigger on cms_redirects
CREATE OR REPLACE FUNCTION public.validate_cms_redirect()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  hop_exists BOOLEAN;
BEGIN
  IF NEW.to_path = NEW.from_path THEN
    RAISE EXCEPTION 'Redirect cannot point to itself.' USING ERRCODE = '22023';
  END IF;

  -- Prevent 2-hop loops (A->B when B->A already exists)
  SELECT EXISTS (
    SELECT 1 FROM public.cms_redirects r
    WHERE r.organization_id = NEW.organization_id
      AND r.active = true
      AND r.from_path = NEW.to_path
      AND r.to_path = NEW.from_path
  ) INTO hop_exists;

  IF hop_exists THEN
    RAISE EXCEPTION 'Redirect would create a cycle between % and %.', NEW.from_path, NEW.to_path
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cms_redirects_no_loop ON public.cms_redirects;
CREATE TRIGGER trg_cms_redirects_no_loop
  BEFORE INSERT OR UPDATE ON public.cms_redirects
  FOR EACH ROW EXECUTE FUNCTION public.validate_cms_redirect();

-- 6. Seed non-sensitive baseline configuration and initial published public website CMS records
-- (Zero staff passwords, zero private CRM records)
INSERT INTO public.organizations (id, name, slug, status)
VALUES ('00000000-0000-0000-0000-000000000001', 'Prakut', 'prakut', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.organization_settings (organization_id)
VALUES ('00000000-0000-0000-0000-000000000001')
ON CONFLICT (organization_id) DO NOTHING;

-- Initial CMS Pages matching existing public routes
INSERT INTO public.cms_pages (id, organization_id, slug, route_path, title, status, seo_title, meta_description, canonical_url, og_title, og_description)
VALUES
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'homepage', '/index.html', 'Homepage', 'published',
   'Prakut | Farm Transformation & Management Company in India',
   'Prakut helps landowners and farm businesses transform agricultural assets through farm management, farm audits, operational improvement, revenue growth and farm development.',
   'https://prakut.com/index.html',
   'Prakut | Farm Transformation & Management Company in India',
   'Prakut helps landowners and farm businesses transform agricultural assets through farm management, farm audits, operational improvement, revenue growth and farm development.'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'farm-transformation', '/farm-transformation.html', 'Farm Transformation', 'published',
   'Farm Transformation Services in India | Prakut',
   'Prakut helps landowners transform agricultural assets through farm health audits, due diligence, farm strategy, development, revenue diversification and business planning.',
   'https://prakut.com/farm-transformation.html',
   'Farm Transformation Services in India | Prakut',
   'Prakut helps landowners transform agricultural assets through farm health audits, due diligence, farm strategy, development, revenue diversification and business planning.'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'farm-operations', '/farm-operations.html', 'Farm Operations', 'published',
   'Farm Management & Operations Services in India | Prakut',
   'Prakut provides professional farm management and operations services covering workforce, SOPs, crop operations, procurement, assets, reporting, cost control and farm performance.',
   'https://prakut.com/farm-operations.html',
   'Farm Management & Operations Services in India | Prakut',
   'Prakut provides professional farm management and operations services covering workforce, SOPs, crop operations, procurement, assets, reporting, cost control and farm performance.'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'farm-health-audit', '/farm-health-audit.html', 'Farm Health Audit', 'published',
   'Farm Health Audit in India | Farm Assessment Services | Prakut',
   'Get an independent Farm Health Audit covering land, water, soil, crops, infrastructure, operations, economics, risks and revenue opportunities before investing further in your farm.',
   'https://prakut.com/farm-health-audit.html',
   'Farm Health Audit in India | Farm Assessment Services | Prakut',
   'An independent assessment of your farm''s land, water, soil, crops, infrastructure, operations, economics, risks and opportunities.'),
  ('10000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001', 'prakut-one', '/prakut-one.html', 'Prakut One', 'published',
   'Prakut One | Digital Farm Management Platform for Modern Agriculture',
   'Prakut One is a digital farm management platform bringing farm operations, people, assets, activities, finances, GIS, IoT and decision support into one operating environment.',
   'https://prakut.com/prakut-one.html',
   'Prakut One | Digital Farm Management Platform for Modern Agriculture',
   'A digital platform designed to bring farm operations, people, assets, activities, finances, GIS, IoT and decision support into one operating environment.'),
  ('10000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000001', 'about', '/about.html', 'About Prakut', 'published',
   'About Prakut | Farm Transformation & Management Company',
   'Learn about Prakut, a farm transformation company helping landowners and agricultural businesses improve farm operations, profitability, revenue and long-term value.',
   'https://prakut.com/about.html',
   'About Prakut | Farm Transformation & Management Company',
   'Prakut helps landowners and agricultural businesses turn farms into professionally managed, productive and commercially viable operating businesses.'),
  ('10000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000001', 'contact', '/contact.html', 'Contact Prakut', 'published',
   'Contact Prakut | Farm Assessment & Consulting in India',
   'Contact Prakut to discuss your farm, farm health audit, farm management, farm development, revenue growth or farm due diligence requirements.',
   'https://prakut.com/contact.html',
   'Contact Prakut | Farm Assessment & Consulting in India',
   'Talk to Prakut about your farm, farm health audit, management, development, revenue growth or due diligence requirements.')
ON CONFLICT (slug) DO NOTHING;

-- Initial Homepage Approved Structured Sections (matches existing index.html verbatim)
INSERT INTO public.cms_page_sections (organization_id, page_id, section_key, section_type, sort_order, content_json, status)
VALUES
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'hero', 'hero', 1, '{
    "eyebrow": "Farm Transformation Partner",
    "heading": "Your Farm Is An Asset. We Turn It Into A Business.",
    "subheading": "Prakut is a farm transformation company helping landowners, farm businesses, and agricultural enterprises improve farm operations.",
    "tagline": "Cultivating Value.",
    "primary_cta_label": "Get a Farm Health Audit",
    "primary_cta_url": "farm-health-audit.html",
    "secondary_cta_label": "Talk to Prakut",
    "secondary_cta_url": "contact.html"
  }'::jsonb, 'published'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'audit_banner', 'cta', 2, '{
    "eyebrow": "Start Here",
    "heading": "Know the health of your farm before you invest another rupee.",
    "body": "An independent assessment of your farm''s land, water, soil, crops, infrastructure, operations, economics, risks, and opportunities — before you commit further capital or time.",
    "primary_cta_label": "Book a Farm Health Audit",
    "primary_cta_url": "farm-health-audit.html",
    "secondary_cta_label": "See what''s included →",
    "secondary_cta_url": "farm-health-audit.html"
  }'::jsonb, 'published'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'pillars', 'service_cards', 3, '{
    "eyebrow": "How We''re Organised",
    "heading": "Not a list of services. Three ways we work with you.",
    "cards": [
      {"number": "01", "title": "Farm Transformation", "description": "For owners who want to change the way their farm operates.", "items": ["Farm Health Audit", "Due Diligence", "Farm Strategy", "Farm Development", "Revenue Diversification"], "cta_label": "Explore Farm Transformation →", "cta_url": "farm-transformation.html"},
      {"number": "02", "title": "Farm Operations", "description": "For owners who want Prakut to help run the farm.", "items": ["Farm Management", "SOP Development", "Workforce Management", "Asset Management", "Procurement"], "cta_label": "Explore Farm Operations →", "cta_url": "farm-operations.html"},
      {"number": "03", "title": "Farm Intelligence", "description": "Technology built around the farm, not the other way around.", "items": ["Prakut One", "Farm Data", "GIS", "IoT", "Decision Support"], "cta_label": "Explore Prakut One →", "cta_url": "prakut-one.html"}
    ]
  }'::jsonb, 'published'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'who_we_work_with', 'rich_text', 4, '{
    "eyebrow": "Who We Work With",
    "heading": "Built for people who take their agricultural assets seriously.",
    "segments": [
      {"number": "01", "title": "Landowners", "description": "You own the land but don''t have the time or expertise to manage it."},
      {"number": "02", "title": "NRI & Absentee Landowners", "description": "You need visibility, accountability, and someone on the ground."},
      {"number": "03", "title": "Farm Businesses", "description": "You need better systems, productivity, and profitability."},
      {"number": "04", "title": "Institutional & Large-Scale Growers", "description": "You need operational discipline across large agricultural assets."},
      {"number": "05", "title": "FPOs & Agricultural Organisations", "description": "You need systems to coordinate production, people, data, and markets."}
    ]
  }'::jsonb, 'published'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'framework', 'rich_text', 5, '{
    "eyebrow": "The Prakut Farm Transformation Framework",
    "heading": "The goal isn''t a more complicated farm. It''s a more predictable one.",
    "rows": [
      {"area": "Land", "improvement": "Land utilisation"},
      {"area": "Water", "improvement": "Water security & efficiency"},
      {"area": "Crops", "improvement": "Crop productivity"},
      {"area": "People", "improvement": "Labour & accountability"},
      {"area": "Process", "improvement": "SOPs & workflows"},
      {"area": "Infrastructure", "improvement": "Farm infrastructure"},
      {"area": "Technology", "improvement": "Digital visibility"},
      {"area": "Markets", "improvement": "Market access"},
      {"area": "Revenue", "improvement": "Multiple income streams"},
      {"area": "Economics", "improvement": "Cost & profitability"}
    ]
  }'::jsonb, 'published'),
  ('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'footer_contact', 'contact_details', 6, '{
    "phone": "+91 98843 06922",
    "whatsapp_url": "https://wa.me/919884306922",
    "location": "Tambaram, Chennai",
    "instagram_url": "https://www.instagram.com/prakutagritech",
    "linkedin_url": "https://www.linkedin.com/company/prakut/",
    "newsletter_placeholder": "Your email",
    "newsletter_button_label": "Notify me",
    "copyright": "© 2026 Prakut. All rights reserved.",
    "tagline": "Cultivating Value."
  }'::jsonb, 'published')
ON CONFLICT (page_id, section_key) DO NOTHING;

-- Initial Published Services matching public site
INSERT INTO public.cms_services (id, organization_id, slug, name, summary, cta_label, cta_url, sort_order, featured, status, seo_title, meta_description)
VALUES
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'farm-health-audit', 'Farm Health Audit',
   'An independent assessment of your farm''s land, water, soil, crops, infrastructure, operations, economics, risks, and opportunities.',
   'Book a Farm Health Audit', 'farm-health-audit.html', 1, true, 'published',
   'Farm Health Audit in India | Farm Assessment Services | Prakut',
   'Independent Farm Health Audit covering land, water, soil, crops, infrastructure, operations, economics, risks and opportunities.'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'farm-transformation', 'Farm Transformation',
   'For owners who want to change the way their farm operates — audit, due diligence, strategy, development, and revenue diversification.',
   'Explore Farm Transformation', 'farm-transformation.html', 2, true, 'published',
   'Farm Transformation Services in India | Prakut',
   'Transform agricultural assets through farm health audits, due diligence, farm strategy and business planning.'),
  ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'farm-operations', 'Farm Operations',
   'For owners who want Prakut to help run the farm — management, SOPs, workforce, crop operations, assets, and procurement.',
   'Explore Farm Operations', 'farm-operations.html', 3, true, 'published',
   'Farm Management & Operations Services in India | Prakut',
   'Professional farm management and operations services covering workforce, SOPs, procurement and performance.'),
  ('20000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'prakut-one', 'Prakut One',
   'Digital farm management platform bringing farm operations, people, assets, activities, finances, GIS, IoT and decision support into one place.',
   'Explore Prakut One', 'prakut-one.html', 4, true, 'published',
   'Prakut One | Digital Farm Management Platform',
   'Digital farm management platform built around the way farms actually work.')
ON CONFLICT (slug) DO NOTHING;

-- Initial Published FAQs matching index.html verbatim
INSERT INTO public.cms_faqs (id, organization_id, question, answer, category, sort_order, status)
VALUES
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'What exactly does Prakut do?', 'Prakut transforms farms into income-generating businesses. We diagnose the farm''s condition, design a plan around it, execute the operations on the ground, and work to grow revenue and profitability from there.', 'General', 1, 'published'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'How is Prakut different from consultants or agronomists?', 'Consultants typically hand over recommendations and step away. Prakut stays for execution — we run the operation and are accountable for the outcome, not just the advice.', 'General', 2, 'published'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'What happens after the Farm Health Audit?', 'You receive a written assessment covering land, infrastructure, crops, water, operations, economics, and risk, along with a prioritised action plan. Whether you move into Farm Transformation or Farm Operations from there depends on your goals and the farm''s fit — there''s no pressure to continue.', 'General', 3, 'published'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000001', 'Why is the audit paid?', 'A serious asset decision deserves a serious assessment. A paid audit requires structured fieldwork and economic analysis, keeps both sides aligned, and filters out casual enquiries.', 'General', 4, 'published'),
  ('30000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000001', 'Do you guarantee returns or income?', 'No. Prakut does not offer guaranteed returns. We focus on building structurally sound farm economics, which improves predictability and long-term performance — not short-term assurances.', 'General', 5, 'published'),
  ('30000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000001', 'Do I need to travel to India to get started?', 'No. The audit and ongoing engagement are designed to run without requiring your physical presence, though you''re welcome to visit anytime.', 'General', 6, 'published')
ON CONFLICT (id) DO NOTHING;

-- Initial immutable published revision for homepage so public-content immediately serves reproducible snapshot
INSERT INTO public.cms_revisions (id, organization_id, content_type, content_id, revision_number, snapshot_json, change_note, is_published_snapshot)
SELECT
  '40000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000001',
  'page',
  p.id,
  1,
  jsonb_build_object(
    'slug', p.slug,
    'route_path', p.route_path,
    'title', p.title,
    'seo_title', p.seo_title,
    'meta_description', p.meta_description,
    'canonical_url', p.canonical_url,
    'og_title', p.og_title,
    'og_description', p.og_description,
    'sections', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'section_key', s.section_key,
        'section_type', s.section_type,
        'sort_order', s.sort_order,
        'content_json', s.content_json
      ) ORDER BY s.sort_order)
      FROM public.cms_page_sections s
      WHERE s.page_id = p.id
    ), '[]'::jsonb)
  ),
  'Baseline snapshot matching existing static prakut.com homepage',
  true
FROM public.cms_pages p
WHERE p.slug = 'homepage'
ON CONFLICT (content_type, content_id, revision_number) DO NOTHING;

UPDATE public.cms_pages
SET published_revision_id = '40000000-0000-0000-0000-000000000001',
    published_at = now()
WHERE slug = 'homepage' AND published_revision_id IS NULL;
