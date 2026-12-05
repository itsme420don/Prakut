-- 202612050001_identity_and_rbac.sql
-- Identity, organization membership, and role-based access control tables for Prakut CRM + CMS.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Canonical staff roles from PRD (01_Product_Requirements_Document.md)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role') THEN
    CREATE TYPE public.app_role AS ENUM (
      'super_admin',
      'crm_manager',
      'sales_business_development',
      'farm_audit_ops_coordinator',
      'content_editor',
      'publisher',
      'read_only_management'
    );
  END IF;
END
$$;

-- Organizations (initialized with Prakut for Release 1; schema supports future multi-org isolation)
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Staff profiles linked 1:1 to auth.users
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  email TEXT NOT NULL,
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  mfa_enforced BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_lower_email ON public.profiles (lower(email));

-- Organization membership
CREATE TABLE IF NOT EXISTS public.organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT true,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organization_members (user_id, active);

-- Organization-scoped role grants (a staff user may hold multiple approved roles)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_org ON public.user_roles (user_id, organization_id);

-- Organization configuration (owner-approved defaults & configurable rules; avoids hardcoding business policy)
CREATE TABLE IF NOT EXISTS public.organization_settings (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  sales_scope TEXT NOT NULL DEFAULT 'assigned' CHECK (sales_scope IN ('assigned', 'organization')),
  duplicate_window_hours INTEGER NOT NULL DEFAULT 72 CHECK (duplicate_window_hours BETWEEN 1 AND 8760),
  lead_sla_hours INTEGER NOT NULL DEFAULT 24 CHECK (lead_sla_hours BETWEEN 1 AND 720),
  raw_payload_retention_days INTEGER CHECK (raw_payload_retention_days IS NULL OR raw_payload_retention_days > 0),
  pipeline_probabilities JSONB NOT NULL DEFAULT '{
    "discovery": null,
    "assessment": null,
    "proposal_preparation": null,
    "proposal_sent": null,
    "negotiation": null,
    "won": 100,
    "lost": 0
  }'::jsonb,
  service_catalogue JSONB NOT NULL DEFAULT '[
    {"key": "farm_health_audit", "label": "Farm Health Audit", "requires_audit": true, "active": true},
    {"key": "farm_management", "label": "Farm Management", "requires_audit": false, "active": true},
    {"key": "farm_development", "label": "Farm Development", "requires_audit": false, "active": true},
    {"key": "revenue_growth", "label": "Revenue Growth", "requires_audit": false, "active": true},
    {"key": "farm_due_diligence", "label": "Farm Due Diligence", "requires_audit": true, "active": true},
    {"key": "prakut_one", "label": "Prakut One", "requires_audit": false, "active": true},
    {"key": "other", "label": "Other", "requires_audit": false, "active": true}
  ]'::jsonb,
  require_consent_checkbox BOOLEAN NOT NULL DEFAULT false,
  consent_text_version TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
