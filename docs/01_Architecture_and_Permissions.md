# 01 — Architecture, Data Model Extensions & Role/Permission Matrix

## 1. Platform Architecture
- **Authoritative Database & Auth:** Supabase PostgreSQL + Supabase Auth (invite-only staff accounts; public sign-up disabled).
- **Storage Separation:**
  - `cms-public-media` (public bucket): approved public website images/PDFs (`jpg`, `png`, `webp`, `gif`, `pdf`, max 10 MB; SVG disallowed initially).
  - `crm-private-docs` (private bucket): farm audit reports, quotations, proposals (max 20 MB; accessed exclusively via 120-second signed URLs generated after staff authorization).
- **Edge Functions:**
  - `public-enquiry` (`verify_jwt = false`): origin-checked, rate-limited, honeypot/reCAPTCHA-validated, idempotent ingestion for all 5 public website forms.
  - `public-content` (`verify_jwt = false`): read-only published CMS snapshot endpoint with `ETag` and `Cache-Control`.
  - `admin-api` (`verify_jwt = true`): authenticated internal router for CRM/CMS/Admin workflows.
  - `send-notification` (`verify_jwt = true`, secret-key invoked): async `notification_outbox` processor.
- **Public Website (`prakut.com/prakut.com/`):** Retains existing static HTML/CSS/JS routes (`index.html`, `index-2.html`, `farm-transformation.html`, `farm-operations.html`, `farm-health-audit.html`, `prakut-one.html`, `about.html`, `contact.html`) with static fallback content if CMS API is unavailable.
- **Internal Admin App (`apps/admin-web/`):** React + TypeScript + Vite SPA built into `prakut.com/prakut.com/admin/` (`base: './'`).

## 2. Additive Data Model Extensions (Beyond `05_Data_Model.md`)
1. `newsletter_subscriptions`: separates email-only footer newsletter signups (`footerNewsletterForm`) from actionable sales pipeline `leads`.
2. `notification_outbox`: decouples internal email/SMS notification delivery and retries from durable enquiry/assignment persistence.
3. `cms_redirects`: safe slug-change redirect mapping (`301`/`302`, loop-prevention trigger, relative path checks to block open redirects).
4. `organization_settings`: centralizes owner-configurable rules (sales scope `assigned` vs `organization`, duplicate window hours, SLA hours, service catalogue, pipeline probabilities, consent checkbox toggle).

## 3. Role & Permission Matrix (Enforced in UI, Edge Functions, and PostgreSQL RLS)

| Capability | `super_admin` | `crm_manager` | `sales_business_development` | `farm_audit_ops_coordinator` | `content_editor` | `publisher` | `read_only_management` | `anon` (Public) |
|---|---|---|---|---|---|---|---|---|
| Dashboard & KPIs | Full Org | Full Org | Own / Permitted | Assigned Audits | — | — | Org Read-Only | Denied |
| Leads View | Full Org | Full Org | Assigned/Created (configurable) | Linked to Assigned Audits | — | — | Org Read-Only (Masked Phone) | Denied |
| Leads Create / Status Edit | Yes | Yes | Own / Permitted | No | — | — | No | Denied |
| Leads Assign / Merge | Yes | Yes | No | No | — | — | No | Denied |
| Leads CSV Export | Full | Full | No | No | — | — | Masked Phone | Denied |
| Contacts & Farms | Full | Full | Own / Permitted | Assigned Read + Farm Ops Edit | — | — | Org Read-Only | Denied |
| Farm Audits | Full | Full | Permitted Read | Assigned Audits Edit + Report Upload | — | — | Org Read-Only | Denied |
| Opportunities & Quotations | Full | Full (Approve + Convert) | Own / Permitted (Draft Quote) | No | — | — | Org Read-Only | Denied |
| Client Projects | Full | Full | Own Read | Own Read | — | — | Org Read-Only | Denied |
| CMS Drafts & Media Upload | Yes | No | No | No | Yes | Yes | Read-Only | Denied |
| CMS Publish / Unpublish / Slugs | Yes | No | No | No | No | Yes | No | Denied |
| Published CMS API Read | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Published Only |
| Staff Invite / Role Grants | Yes | No | No | No | No | No | No | Denied |
| Audit Logs | Read | Read | No | No | No | No | Read | Denied |

## 4. Product-Owner Decisions Pending Confirmation
1. Canonical homepage target (`index.html` vs `index-2.html`; both remain active).
2. Approved privacy notice & consent checkbox text (`consent_text_version`, `require_consent_checkbox`).
3. Sales visibility default (`assigned` vs `organization` in `organization_settings`).
4. Stage probability defaults, retention days (`raw_payload_retention_days`), and assignment SLA hours.
5. Notification provider (`RESEND_API_KEY` / SMTP relay), sender address, and recipient list.
6. Mandatory MFA enforcement policy for `super_admin` and `publisher`.
7. Server-side reCAPTCHA Enterprise `RECAPTCHA_API_KEY` and `RECAPTCHA_PROJECT_ID` credentials.
