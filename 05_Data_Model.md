# 05 — Proposed Data Model

## 1. Design principles

- PostgreSQL UUID primary keys.
- `created_at` and `updated_at` on mutable business entities.
- UTC timestamps; display in Asia/Kolkata where appropriate.
- Explicit foreign keys and indexes for frequently searched fields.
- Prefer archive/status fields over hard deletion for business history.
- Separate CRM and CMS tables logically; consider separate schemas if this makes grants clearer.
- Enable RLS for all tables exposed through the Supabase Data API.
- Store files in Supabase Storage and persist object paths, not public long-lived URLs, for private documents.

## 2. Core entities

### Identity and access
- `profiles`: `id` (matches `auth.users.id`), display name, active flag, timestamps.
- `organizations`: id, name, status, timestamps. Initially Prakut may have one organization but keep the relationship explicit.
- `organization_members`: organization_id, user_id, active, joined_at.
- `user_roles`: organization_id, user_id, role, granted_by, granted_at.
- Optional `user_app_access` if future Prakut applications need explicit module entitlements.

### CRM
- `contacts`: id, organization_id, full_name, normalized_phone, email, organization_name, job_title, preferred_contact_method, notes, status, created_by, timestamps.
- `farms`: id, organization_id, name, area_value, area_unit, address, district, state, latitude, longitude, current_activities, infrastructure_summary, notes, status, created_by, timestamps.
- `farm_contacts`: farm_id, contact_id, relationship_type, is_primary, created_at.
- `leads`: id, organization_id, lead_number, full_name_snapshot, phone_snapshot, email_snapshot, contact_id, farm_id, source, source_detail, source_page, campaign, service_interest, message, status, priority, assigned_to, duplicate_of, consent_status, consent_text_version, consented_at, closed_reason, created_at, updated_at.
- `form_submissions`: id, idempotency_key, form_type, source_page, received_at, processing_status, lead_id, payload_redacted, correlation_id. Do not store unnecessary sensitive raw payload indefinitely.
- `activities`: id, organization_id, type, subject, description, lead_id, contact_id, farm_id, opportunity_id, audit_request_id, assigned_to, due_at, completed_at, outcome, created_by, timestamps.
- `audit_requests`: id, organization_id, audit_number, lead_id, contact_id, farm_id, service_type, requested_window_start, requested_window_end, appointment_at, status, assigned_auditor, report_status, private_report_path, location_notes, internal_notes, created_by, timestamps.
- `opportunities`: id, organization_id, opportunity_number, name, lead_id, contact_id, farm_id, service_type, stage, estimated_value, currency, probability, expected_close_date, owner_id, next_step, loss_reason, won_at, lost_at, created_by, timestamps.
- `quotations`: id, organization_id, quotation_number, opportunity_id, version_number, amount, currency, validity_date, status, private_file_path, sent_at, approved_by, notes, created_by, timestamps.
- `projects`: id, organization_id, project_number, name, opportunity_id, contact_id, farm_id, service_scope, status, start_date, owner_id, created_by, timestamps.
- `assignment_history`: id, entity_type, entity_id, old_user_id, new_user_id, changed_by, changed_at.
- `audit_logs`: id, organization_id, actor_id, action, entity_type, entity_id, before_data_redacted, after_data_redacted, correlation_id, created_at.

### CMS
- `cms_pages`: id, slug, title, status, seo_title, meta_description, canonical_url, og_title, og_description, og_image_id, published_revision_id, created_by, updated_by, timestamps.
- `cms_page_sections`: id, page_id, section_type, sort_order, content_json, created_by, timestamps.
- `cms_services`: id, slug, name, summary, status, seo_title, meta_description, created_by, updated_by, timestamps.
- `cms_faqs`: id, question, answer, category, sort_order, status, created_by, updated_by, timestamps.
- `cms_media_assets`: id, storage_path, original_filename, mime_type, byte_size, alt_text, caption, visibility, uploaded_by, timestamps.
- `cms_revisions`: id, content_type, content_id, revision_number, snapshot_json, change_note, created_by, created_at.
- `cms_publishing_events`: id, content_type, content_id, revision_id, action, actor_id, created_at.

## 3. Relationships

- One contact can own/represent many farms via `farm_contacts`.
- One contact can have many leads and opportunities.
- One farm can have many leads, audit requests and projects.
- One lead can have many activities and opportunities.
- One opportunity can have many quotation versions and at most one initial converted project unless business rules explicitly allow multiple projects.
- One page has many sections and revisions.
- CMS published content is served from published revisions only.
- CRM private files and CMS public media must use separate buckets or rigorously separated paths/policies.

## 4. Suggested indexes and constraints

- Unique: `cms_pages.slug`, `cms_services.slug`, `lead_number`, `audit_number`, `opportunity_number`, `quotation_number`, `project_number`.
- Unique partial/index as appropriate for `form_submissions.idempotency_key`.
- Index `leads(status, created_at)`, `leads(assigned_to, status)`, `leads(source, created_at)`.
- Index `contacts(normalized_phone)`, `contacts(lower(email))` if supported through a functional index.
- Index `activities(assigned_to, due_at, completed_at)`.
- Index `audit_requests(status, appointment_at)`.
- Index `opportunities(stage, expected_close_date, owner_id)`.
- Index CMS published lookups by `slug` and status.
- Add checks for positive farm area, non-negative amounts and valid probability ranges.
- Use explicit enum/check constraints or lookup tables consistently; avoid uncontrolled free-text statuses.

## 5. RLS and data access

- Public anonymous role: no access to CRM tables.
- Public website can read only published CMS data through a narrow view or Edge Function.
- Public form submission should call an Edge Function; it should not insert directly into `leads` or `contacts` using a public key.
- Authenticated staff: only records allowed by organization membership and role/assignment policies.
- CMS editors: edit drafts and media only within granted permissions.
- Publishers: publish/unpublish and restore approved revisions.
- Secret-key use bypasses RLS; restrict it to server-side functions and keep operations narrow, validated and logged.
- Test both allowed and denied access for each table and operation.

## 6. Migration notes

Before migrating, inventory existing tables and data. Map old IDs to UUIDs if needed; retain legacy IDs in a migration mapping table. Clean duplicates conservatively. Do not infer or silently overwrite consent, source or ownership data. Run migration on a copy first, compare record counts and spot-check records, then obtain sign-off.

## 7. ER diagram

```mermaid
erDiagram
  CONTACT ||--o{ FARM_CONTACT : linked
  FARM ||--o{ FARM_CONTACT : linked
  CONTACT ||--o{ LEAD : associated
  FARM ||--o{ LEAD : concerns
  LEAD ||--o{ ACTIVITY : has
  LEAD ||--o{ AUDIT_REQUEST : may_create
  FARM ||--o{ AUDIT_REQUEST : assessed
  LEAD ||--o{ OPPORTUNITY : qualifies
  OPPORTUNITY ||--o{ QUOTATION : priced_by
  OPPORTUNITY ||--o| PROJECT : converts_to
  CMS_PAGE ||--o{ CMS_PAGE_SECTION : contains
  CMS_PAGE ||--o{ CMS_REVISION : versions
```
