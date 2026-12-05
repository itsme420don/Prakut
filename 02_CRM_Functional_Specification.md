# 02 — CRM Functional Specification

## 1. CRM objective

Provide a single source of truth for website enquiries, landowner contacts, farms, audit requests, sales activities, opportunities and client engagements.

## 2. Modules

### 2.1 Dashboard
Display:
- New leads today/this week/this month.
- Leads by status, source, service and owner.
- Follow-ups due today and overdue.
- Upcoming farm audit appointments.
- Open opportunities by stage and estimated value.
- Won/lost counts and reasons.
Filters: date range, owner, service, source, status. All figures must derive from database queries, not hardcoded sample values.

### 2.2 Leads
Fields:
- `id`, `lead_number`, `full_name`, `phone`, `email`
- `source`, `source_detail`, `source_page`, `campaign`
- `service_interest`, `message`, `status`, `priority`
- `assigned_to`, `contact_id`, `farm_id`, `created_at`, `updated_at`
- `consent_status`, `consent_text_version`, `consented_at`
- `duplicate_of` (nullable), `closed_reason` (nullable)

Suggested status values: `new`, `attempting_contact`, `contacted`, `qualified`, `nurture`, `converted`, `disqualified`, `closed_lost`. Product owner must approve final labels and transitions.

Functions:
- List/search/filter/sort leads.
- Open detail view with related contact, farm, activities and opportunities.
- Assign/reassign with assignment history.
- Change status only through valid transitions.
- Record disqualification/closed reason when required.
- Merge duplicates only for authorized roles; preserve references and audit log.
- Export permitted records to CSV with an audit entry.

### 2.3 Contacts
Fields: name, phone(s), email(s), preferred contact method, organization, role, communication preferences, notes, created/updated timestamps.

Rules:
- A contact can relate to multiple farms and leads.
- Normalize phone/email for duplicate suggestions; do not silently merge.
- Restrict sensitive free-text notes and discourage collection of unnecessary personal data.

### 2.4 Farms
Fields: farm name/label, location address, district, state, coordinates (optional), area value, area unit, current crops/activities, irrigation/infrastructure summary, ownership/contact relationship, source, notes, created/updated timestamps.

Rules:
- Store area as numeric plus unit; use a canonical unit for reporting.
- Multiple contacts may be related to a farm where needed.
- A farm may be linked to multiple enquiries and audit requests.
- Exact land-title/legal data is out of scope unless separately approved and access-restricted.

### 2.5 Farm audit requests
Fields: audit number, lead/contact/farm links, requested service, requested date/time window, appointment status, assigned auditor, location/access notes, internal notes, report status, report file reference, outcome.

Suggested statuses: `requested`, `contact_pending`, `scheduled`, `in_progress`, `report_pending`, `completed`, `cancelled`. Approve final state machine before implementation.

Rules:
- Audit appointment time zone is Asia/Kolkata by default; store timestamps in UTC and render local time.
- Do not expose internal audit notes or reports through the public website.
- Uploaded report files must use private storage and signed, short-lived URLs for authorized staff.

### 2.6 Activities and tasks
Activity types: call, email, meeting, site_visit, note, follow_up, task.
Fields: subject, description, related lead/contact/farm/opportunity/audit, assigned user, due date, completion date, outcome, created by.
Rules:
- Tasks have open/completed/cancelled states.
- Overdue means due time has passed and task is not completed/cancelled.
- Record activity creation/completion and changes in audit history.
- Do not imply that an email or message was sent unless provider delivery confirms it.

### 2.7 Opportunities
Fields: opportunity name, contact, farm, lead, service, stage, estimated value/currency, probability, expected close date, owner, next step, loss reason, won/lost timestamp.

Suggested stages: `discovery`, `assessment`, `proposal_preparation`, `proposal_sent`, `negotiation`, `won`, `lost`. Final stages and probability defaults are configuration decisions.

Rules:
- Won/Lost are terminal until a privileged user reopens with a recorded reason.
- A Won opportunity can generate a client engagement/project record.
- Pipeline value reports must exclude terminal Lost opportunities and clearly define weighted vs unweighted value.

### 2.8 Quotations and proposals
Release 1 may track uploaded/generated documents without building a document-generation engine.
Fields: reference number, opportunity, version, amount/currency, validity date, status (`draft`, `internal_review`, `approved`, `sent`, `accepted`, `rejected`, `expired`), file path, sent timestamp, notes.
- Only authorized roles may approve.
- File storage is private.
- Keep versions; do not overwrite a previously sent version.
- Financial amounts require currency and clear tax/discount handling if those fields are implemented.

### 2.9 Clients/projects
On a Won opportunity, create a client engagement/project linked to the contact, farm and opportunity. Prevent duplicate conversion. Store service scope, start date, owner, status, reference documents and links to future systems.
Do not implement invoicing/accounting in this CRM release.

### 2.10 Reports
- Leads by source and period.
- Conversion by stage and owner.
- Overdue activities.
- Audits by status and date.
- Opportunities by stage, service and estimated value.
- Won/lost reasons.
Every report must use authorized data scope and document its calculation.

## 3. Current website form inventory baseline

The inspected homepage includes a farm assessment form with name, phone, email, farm location (district/state), farm size, current crop/activity and service need. The footer also includes an email capture/“Notify me” form. The site exposes Farm Health Audit and general contact calls to action. Inventory the dedicated Contact and Farm Health Audit pages and verify their exact fields and current handlers before connecting them.

## 4. Public form ingestion

Forms on the current site may include contact, general assessment, farm health audit and service-specific enquiries. Confirm actual forms during technical discovery.

Server flow:
1. Accept only expected HTTP method/content type.
2. Apply rate limits, bot controls and payload size limits.
3. Validate and normalize fields server-side.
4. Validate consent if required for the form.
5. Write a raw submission receipt and structured CRM records in one database transaction where possible, or use a recoverable idempotent workflow.
6. Assign source/page/campaign metadata from allowlisted values; do not trust arbitrary hidden fields for authorization.
7. Return a generic success reference.
8. Trigger notifications asynchronously; notification failure must not delete the submission.
9. Log technical failures without logging full sensitive payloads.

Idempotency: accept a generated submission UUID/idempotency token. Repeated retries with the same token return the existing submission result.

Duplicate handling: detect likely duplicate phone/email within a configurable time window. Create the submission record regardless; flag the possible duplicate for staff review rather than silently dropping it.

## 5. Validation and business rules

- Required fields and field limits are defined per form.
- Phone numbers are normalized to a consistent format where possible.
- Email is trimmed and normalized to lowercase.
- Farm area must be positive and within configured safe limits.
- Service choices come from server-controlled configuration.
- HTML is treated as text; reject or sanitize unsafe markup.
- Status changes must follow the approved state machine.
- Delete operations should generally be soft-delete/archive for business records; retention and erasure requests follow the approved policy.
- All create/update/assign/merge/export/publish actions on sensitive records are auditable.

## 6. Error handling

- User-facing messages are concise and do not expose database errors.
- Validation failures return field-specific errors.
- Authentication failures return 401; authorization failures return 403 (or a consistent 404 where existence disclosure is a concern).
- Rate limiting returns 429.
- Temporary service failures return 5xx with a correlation ID.
- A saved submission is never reported as lost solely because email notification failed.
