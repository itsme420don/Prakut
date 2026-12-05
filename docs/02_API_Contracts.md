# 02 — API Contracts Reference

All endpoints emit JSON with ISO 8601 UTC timestamps, UUID IDs, and `X-Correlation-Id` (`meta.request_id` / `error.request_id`).

## 1. Public Endpoints

### `POST /functions/v1/public-enquiry`
Accepts `application/json` (max 32 KB). Allowed `form_type`: `HOME_ASSESSMENT`, `CONTACT_FORM`, `FARM_HEALTH_AUDIT`, `PRAKUT_ONE_INTEREST`, `NEWSLETTER_SIGNUP`.
- **Idempotency:** Requires client UUID `idempotency_key`. Replays return `200` with existing `submission_reference`.
- **Responses:**
  - `201`: `{ data: { submission_reference, lead_number?, audit_number?, subscription_reference?, status, duplicate_detected? }, meta: { request_id } }`
  - `200`: Idempotent retry or honeypot short-circuit.
  - `400` / `422`: Validation or allowlist rejection (`fields` map included).
  - `429`: IP-hash or email rate limit exceeded.

### `GET /functions/v1/public-content`
Query params:
- `?type=bundle&slug=homepage` (returns published `page`, `services`, `faqs`, `redirects`)
- `?type=page&slug=<slug>`
- `?type=service&slug=<slug>`
- `?type=services`
- `?type=faqs`
- **Caching:** Returns `ETag` and `Cache-Control: public, max-age=60, stale-while-revalidate=300`; honors `If-None-Match` (`304`).
- **Isolation:** Returns `404` for drafts or unknown slugs without leaking internal status.

## 2. Internal Admin Endpoints (`/functions/v1/admin-api/v1/*`)
Requires `Authorization: Bearer <staff_jwt>`. Ordinary CRUD also uses RLS-protected `@supabase/supabase-js` queries directly.

| Method & Path | Role Gate | Purpose |
|---|---|---|
| `GET /v1/dashboard` | CRM Staff | Live filtered KPIs and breakdowns |
| `GET /v1/leads` | CRM Leads View | Server-paginated search/filter with phone masking |
| `POST /v1/leads/:id/assign` | `super_admin`, `crm_manager` | Assign owner + `assignment_history` + outbox + audit |
| `POST /v1/leads/:id/merge` | `super_admin`, `crm_manager` | Re-link child records and mark duplicate lead |
| `POST /v1/exports/leads` | `super_admin`, `crm_manager`, `read_only_management` | Formula-safe, masked CSV export + audit log |
| `POST /v1/contacts`, `POST /v1/farms` | CRM Write | Validated contact & farm creation |
| `POST /v1/audit-requests/:id/report-url` | Authorized Audit Staff | Short-lived (120s) signed URL for private audit PDF |
| `POST /v1/opportunities/:id/convert` | `super_admin`, `crm_manager` | Idempotent Won-to-Project conversion |
| `POST /v1/quotations/:id/file-url` | Authorized Sales/Mgr | Short-lived (120s) signed URL for private quotation PDF |
| `GET /v1/reports/:report_name` | Reports View | `overdue_activities`, `leads_by_source`, `opportunities_pipeline`, `audits_summary` |
| `GET /v1/cms/preview/:id` | CMS Staff | Authenticated non-indexable draft preview (`X-Robots-Tag: noindex`) |
| `PATCH /v1/cms/pages/:id` | CMS Edit | Schema-validated draft save + revision snapshot (+ slug redirect for Publisher+) |
| `POST /v1/cms/pages/:id/submit-review` | CMS Edit | Transition page to `in_review` |
| `POST /v1/cms/pages/:id/publish` | `super_admin`, `publisher` | Create immutable published snapshot + audit event |
| `POST /v1/cms/pages/:id/unpublish` | `super_admin`, `publisher` | Remove from public API preserving revision history |
| `POST /v1/cms/pages/:id/restore/:rev_id` | CMS Edit | Restore historical snapshot as new draft revision |
| `GET, POST /v1/admin/users` | `super_admin` | List staff & invite via Supabase Auth |

## 3. Internal Notification Worker (`POST /functions/v1/send-notification`)
Invoked server-side with `SUPABASE_SECRET_KEY`. Processes `notification_outbox` rows (`pending` -> `sent` | `failed` | `skipped_unconfigured`).
