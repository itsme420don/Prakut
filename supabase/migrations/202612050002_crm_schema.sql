-- 202612050002_crm_schema.sql
-- CRM tables, reference sequences, constraints, and indexes (05_Data_Model.md + additive operational tables).

-- Concurrency-safe sequences for human-readable reference numbers
CREATE SEQUENCE IF NOT EXISTS public.seq_submission_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_lead_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_audit_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_opportunity_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_quotation_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_project_number START 1;
CREATE SEQUENCE IF NOT EXISTS public.seq_newsletter_number START 1;

CREATE OR REPLACE FUNCTION public.next_ref_number(prefix TEXT, seq_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_val BIGINT;
  yr TEXT;
BEGIN
  EXECUTE format('SELECT nextval(%L)', seq_name) INTO next_val;
  yr := to_char(timezone('UTC', now()), 'YYYY');
  RETURN format('%s-%s-%s', prefix, yr, lpad(next_val::TEXT, 6, '0'));
END;
$$;

-- Contacts (supports minimal email-only records without inventing names or phones)
CREATE TABLE IF NOT EXISTS public.contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  full_name TEXT,
  phone_raw TEXT,
  normalized_phone TEXT,
  email TEXT,
  organization_name TEXT,
  job_title TEXT,
  preferred_contact_method TEXT NOT NULL DEFAULT 'phone' CHECK (preferred_contact_method IN ('phone', 'email', 'whatsapp', 'any')),
  communication_preferences JSONB NOT NULL DEFAULT '{"allow_phone": true, "allow_email": true, "allow_whatsapp": true}'::jsonb,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_contacts_channel CHECK (
    (normalized_phone IS NOT NULL AND length(trim(normalized_phone)) > 0)
    OR (email IS NOT NULL AND length(trim(email)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_contacts_org_phone ON public.contacts (organization_id, normalized_phone) WHERE normalized_phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_org_email ON public.contacts (organization_id, lower(email)) WHERE email IS NOT NULL;

-- Farms (stores explicit numeric area + unit and preserves original raw size text)
CREATE TABLE IF NOT EXISTS public.farms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  area_value NUMERIC(12,2) CHECK (area_value IS NULL OR (area_value > 0 AND area_value <= 1000000)),
  area_unit TEXT CHECK (area_unit IS NULL OR area_unit IN ('acre', 'hectare', 'bigha', 'sqft', 'sqm', 'gunta', 'cent')),
  area_raw TEXT,
  address TEXT,
  district TEXT,
  state TEXT,
  latitude NUMERIC(9,6) CHECK (latitude IS NULL OR (latitude BETWEEN -90 AND 90)),
  longitude NUMERIC(9,6) CHECK (longitude IS NULL OR (longitude BETWEEN -180 AND 180)),
  current_activities TEXT,
  infrastructure_summary TEXT,
  source TEXT DEFAULT 'website',
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farms_org_location ON public.farms (organization_id, state, district);

-- Many-to-many junction between farms and contacts
CREATE TABLE IF NOT EXISTS public.farm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL DEFAULT 'owner' CHECK (relationship_type IN ('owner', 'co_owner', 'manager', 'representative', 'lessee', 'advisor')),
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_farm_contacts_contact ON public.farm_contacts (contact_id);
CREATE INDEX IF NOT EXISTS idx_farm_contacts_farm ON public.farm_contacts (farm_id);

-- Leads (snapshot fields nullable for minimal Prakut One email-only leads; at least one channel required)
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  lead_number TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('PRK', 'seq_lead_number'),
  full_name_snapshot TEXT,
  phone_snapshot TEXT,
  normalized_phone_snapshot TEXT,
  email_snapshot TEXT,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  farm_id UUID REFERENCES public.farms(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'website',
  source_detail TEXT,
  source_page TEXT,
  campaign JSONB,
  form_type TEXT,
  service_interest TEXT,
  farm_location_snapshot TEXT,
  farm_size_snapshot TEXT,
  current_crop_snapshot TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'attempting_contact', 'contacted', 'qualified', 'nurture', 'converted', 'disqualified', 'closed_lost')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  duplicate_of UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  consent_status TEXT NOT NULL DEFAULT 'not_collected' CHECK (consent_status IN ('granted', 'declined', 'not_collected')),
  consent_text_version TEXT,
  consented_at TIMESTAMPTZ,
  closed_reason TEXT,
  internal_notes TEXT,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_leads_contact_channel CHECK (
    (email_snapshot IS NOT NULL AND length(trim(email_snapshot)) > 0)
    OR (normalized_phone_snapshot IS NOT NULL AND length(trim(normalized_phone_snapshot)) > 0)
    OR (phone_snapshot IS NOT NULL AND length(trim(phone_snapshot)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_leads_org_status_created ON public.leads (organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_org_assigned_status ON public.leads (organization_id, assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_leads_org_source_created ON public.leads (organization_id, source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_norm_phone ON public.leads (organization_id, normalized_phone_snapshot) WHERE normalized_phone_snapshot IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_lower_email ON public.leads (organization_id, lower(email_snapshot)) WHERE email_snapshot IS NOT NULL;

-- Additive table: Newsletter subscriptions separated from sales pipeline leads
CREATE TABLE IF NOT EXISTS public.newsletter_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  subscription_reference TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('NWS', 'seq_newsletter_number'),
  email TEXT NOT NULL CHECK (email = lower(trim(email)) AND length(email) > 3),
  source_page TEXT NOT NULL,
  campaign JSONB,
  status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed', 'unsubscribed')),
  consent_status TEXT NOT NULL DEFAULT 'not_collected' CHECK (consent_status IN ('granted', 'declined', 'not_collected')),
  consent_text_version TEXT,
  consented_at TIMESTAMPTZ,
  subscribed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unsubscribed_at TIMESTAMPTZ,
  UNIQUE (organization_id, email)
);

-- Durable public form submission receipt with strict idempotency
CREATE TABLE IF NOT EXISTS public.form_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  submission_reference TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('SUB', 'seq_submission_number'),
  idempotency_key UUID NOT NULL UNIQUE,
  form_type TEXT NOT NULL CHECK (form_type IN ('HOME_ASSESSMENT', 'CONTACT_FORM', 'FARM_HEALTH_AUDIT', 'PRAKUT_ONE_INTEREST', 'NEWSLETTER_SIGNUP')),
  source_page TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_status TEXT NOT NULL DEFAULT 'processed' CHECK (processing_status IN ('received', 'processed', 'duplicate_flagged', 'failed')),
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  newsletter_subscription_id UUID REFERENCES public.newsletter_subscriptions(id) ON DELETE SET NULL,
  payload_redacted JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_hash TEXT,
  correlation_id UUID NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_form_submissions_ip_received ON public.form_submissions (ip_hash, received_at DESC) WHERE ip_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_form_submissions_form_received ON public.form_submissions (form_type, received_at DESC);

-- Farm audit requests & appointment scheduling
CREATE TABLE IF NOT EXISTS public.audit_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  audit_number TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('AUD', 'seq_audit_number'),
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  farm_id UUID REFERENCES public.farms(id) ON DELETE SET NULL,
  service_type TEXT NOT NULL DEFAULT 'Farm Health Audit',
  requested_window_start TIMESTAMPTZ,
  requested_window_end TIMESTAMPTZ,
  appointment_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'contact_pending', 'scheduled', 'in_progress', 'report_pending', 'completed', 'cancelled')),
  assigned_auditor UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  report_status TEXT NOT NULL DEFAULT 'not_started' CHECK (report_status IN ('not_started', 'in_progress', 'ready', 'delivered')),
  private_report_path TEXT,
  outcome TEXT,
  location_notes TEXT,
  internal_notes TEXT,
  reopen_reason TEXT,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_requests_org_status_appt ON public.audit_requests (organization_id, status, appointment_at);
CREATE INDEX IF NOT EXISTS idx_audit_requests_auditor ON public.audit_requests (assigned_auditor, status);

-- Sales opportunities & pipeline
CREATE TABLE IF NOT EXISTS public.opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  opportunity_number TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('OPP', 'seq_opportunity_number'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  farm_id UUID REFERENCES public.farms(id) ON DELETE SET NULL,
  service_type TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'discovery' CHECK (stage IN ('discovery', 'assessment', 'proposal_preparation', 'proposal_sent', 'negotiation', 'won', 'lost')),
  estimated_value NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  probability INTEGER NOT NULL DEFAULT 20 CHECK (probability BETWEEN 0 AND 100),
  expected_close_date DATE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  next_step TEXT,
  loss_reason TEXT,
  reopen_reason TEXT,
  won_at TIMESTAMPTZ,
  lost_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opportunities_org_stage_close ON public.opportunities (organization_id, stage, expected_close_date, owner_id);

-- Versioned quotations & proposals (file/status tracking only for Release 1)
CREATE TABLE IF NOT EXISTS public.quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  quotation_number TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('QTN', 'seq_quotation_number'),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  validity_date DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'internal_review', 'approved', 'sent', 'accepted', 'rejected', 'expired')),
  private_file_path TEXT,
  sent_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_quotations_opp ON public.quotations (opportunity_id, version_number DESC);

-- Client projects converted from Won opportunities (unique opportunity_id guarantees idempotent 1:1 conversion)
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_number TEXT NOT NULL UNIQUE DEFAULT public.next_ref_number('PRJ', 'seq_project_number'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  opportunity_id UUID NOT NULL UNIQUE REFERENCES public.opportunities(id) ON DELETE RESTRICT,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  farm_id UUID REFERENCES public.farms(id) ON DELETE SET NULL,
  service_scope TEXT,
  status TEXT NOT NULL DEFAULT 'onboarding' CHECK (status IN ('onboarding', 'active', 'on_hold', 'completed', 'cancelled')),
  start_date DATE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reference_documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  external_refs JSONB NOT NULL DEFAULT '{}'::jsonb,
  archived_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Activities & tasks
CREATE TABLE IF NOT EXISTS public.activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('call', 'email', 'meeting', 'site_visit', 'note', 'follow_up', 'task')),
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0),
  description TEXT,
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  farm_id UUID REFERENCES public.farms(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  audit_request_id UUID REFERENCES public.audit_requests(id) ON DELETE SET NULL,
  assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  task_status TEXT NOT NULL DEFAULT 'open' CHECK (task_status IN ('open', 'completed', 'cancelled')),
  due_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  completed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  outcome TEXT,
  delivery_confirmed BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activities_assigned_due ON public.activities (organization_id, assigned_to, task_status, due_at);
CREATE INDEX IF NOT EXISTS idx_activities_lead ON public.activities (lead_id, created_at DESC) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_activities_opp ON public.activities (opportunity_id, created_at DESC) WHERE opportunity_id IS NOT NULL;

-- Assignment history
CREATE TABLE IF NOT EXISTS public.assignment_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('lead', 'audit_request', 'opportunity', 'project', 'activity')),
  entity_id UUID NOT NULL,
  old_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  new_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assignment_history_entity ON public.assignment_history (entity_type, entity_id, changed_at DESC);

-- Append-only system audit logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  before_data_redacted JSONB,
  after_data_redacted JSONB,
  correlation_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON public.audit_logs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);

-- Additive table: Async notification outbox for reliable decoupled notifications & retries
CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  recipient TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'sms', 'whatsapp', 'webhook')),
  payload_redacted JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped_unconfigured')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  next_retry_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  correlation_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_pending ON public.notification_outbox (status, next_retry_at) WHERE status IN ('pending', 'failed');
