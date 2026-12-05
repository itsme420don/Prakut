-- 202612050003_cms_schema.sql
-- CMS tables for pages, structured sections, services, FAQs, media library, immutable revisions, publishing audit, and redirects.

CREATE TABLE IF NOT EXISTS public.cms_media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'cms-public-media' CHECK (storage_bucket = 'cms-public-media'),
  storage_path TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf')),
  byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 10485760),
  alt_text TEXT,
  caption TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'archived')),
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cms_pages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  route_path TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(trim(title)) > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'published', 'archived')),
  seo_title TEXT,
  meta_description TEXT,
  canonical_url TEXT,
  og_title TEXT,
  og_description TEXT,
  og_image_id UUID REFERENCES public.cms_media_assets(id) ON DELETE SET NULL,
  published_revision_id UUID,
  published_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cms_pages_slug_status ON public.cms_pages (slug, status);

CREATE TABLE IF NOT EXISTS public.cms_page_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  page_id UUID NOT NULL REFERENCES public.cms_pages(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL CHECK (section_key ~ '^[a-z0-9_]+$'),
  section_type TEXT NOT NULL CHECK (section_type IN ('hero', 'rich_text', 'service_cards', 'image_text', 'faq_list', 'cta', 'contact_details')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  content_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'published', 'archived')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (page_id, section_key)
);

CREATE INDEX IF NOT EXISTS idx_cms_sections_page_order ON public.cms_page_sections (page_id, sort_order);

CREATE TABLE IF NOT EXISTS public.cms_services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  summary TEXT NOT NULL,
  body_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  hero_media_id UUID REFERENCES public.cms_media_assets(id) ON DELETE SET NULL,
  cta_label TEXT,
  cta_url TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  featured BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'published', 'archived')),
  seo_title TEXT,
  meta_description TEXT,
  published_revision_id UUID,
  published_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cms_services_status_order ON public.cms_services (status, sort_order);

CREATE TABLE IF NOT EXISTS public.cms_faqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  question TEXT NOT NULL CHECK (length(trim(question)) > 0),
  answer TEXT NOT NULL CHECK (length(trim(answer)) > 0),
  category TEXT NOT NULL DEFAULT 'General',
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'published', 'archived')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cms_faqs_status_order ON public.cms_faqs (status, sort_order);

-- Immutable snapshots of pages, services, and site settings
CREATE TABLE IF NOT EXISTS public.cms_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL CHECK (content_type IN ('page', 'service', 'faq_bundle', 'site_settings')),
  content_id UUID NOT NULL,
  revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
  snapshot_json JSONB NOT NULL,
  change_note TEXT,
  is_published_snapshot BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (content_type, content_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_cms_revisions_lookup ON public.cms_revisions (content_type, content_id, revision_number DESC);

-- Publishing audit events
CREATE TABLE IF NOT EXISTS public.cms_publishing_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL CHECK (content_type IN ('page', 'service', 'faq', 'site_settings')),
  content_id UUID NOT NULL,
  revision_id UUID REFERENCES public.cms_revisions(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('submit_review', 'approve', 'publish', 'unpublish', 'restore', 'archive')),
  reason TEXT,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cms_pub_events_content ON public.cms_publishing_events (content_type, content_id, created_at DESC);

-- Safe redirect mapping for approved slug changes (loop/open-redirect safe)
CREATE TABLE IF NOT EXISTS public.cms_redirects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  from_path TEXT NOT NULL UNIQUE CHECK (from_path LIKE '/%' AND from_path !~ '^//'),
  to_path TEXT NOT NULL CHECK (to_path LIKE '/%' AND to_path !~ '^//'),
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301, 302)),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_redirect_no_self_loop CHECK (from_path <> to_path)
);

-- Foreign key link from pages/services back to published revision (added after cms_revisions exists)
ALTER TABLE public.cms_pages
  DROP CONSTRAINT IF EXISTS fk_cms_pages_published_rev,
  ADD CONSTRAINT fk_cms_pages_published_rev FOREIGN KEY (published_revision_id) REFERENCES public.cms_revisions(id) ON DELETE SET NULL;

ALTER TABLE public.cms_services
  DROP CONSTRAINT IF EXISTS fk_cms_services_published_rev,
  ADD CONSTRAINT fk_cms_services_published_rev FOREIGN KEY (published_revision_id) REFERENCES public.cms_revisions(id) ON DELETE SET NULL;
