# 06 — API Specification

## 1. API approach

Use Supabase Auth, PostgreSQL, Storage and Edge Functions. The current public website calls only public-content read endpoints and public form-ingestion endpoints. Internal admin operations require a valid staff session and role checks.

For the initial release, use versioned function routes or a single router with a stable version prefix, e.g. `/functions/v1/public-enquiry` and `/functions/v1/admin-api/v1/...`. Keep business logic in small service modules and avoid exposing privileged database operations directly to browsers.

## 2. Common conventions

- JSON request/response bodies; UTF-8.
- Timestamps ISO 8601; server stores UTC.
- UUIDs for resource IDs.
- Pagination: `limit` (default 25, max 100), `cursor` or `offset` consistently.
- Filtering: allowlisted filter names only.
- Sort: allowlisted field + direction only.
- Use idempotency key for public form submissions and conversion operations.
- Correlation ID in response headers and logs.
- Never return stack traces, SQL errors or secrets.

Standard success:
```json
{
  "data": {},
  "meta": { "request_id": "uuid" }
}
```

Standard error:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please review the submitted fields.",
    "fields": { "phone": "A valid phone number is required." },
    "request_id": "uuid"
  }
}
```

## 3. Public endpoints

### `POST /functions/v1/public-enquiry`
Purpose: accept approved website form types and create a durable submission.

Request example:
```json
{
  "form_type": "farm_health_audit",
  "idempotency_key": "client-generated-uuid",
  "source_page": "/farm-health-audit.html",
  "campaign": null,
  "contact": {
    "full_name": "Example Visitor",
    "phone": "+91XXXXXXXXXX",
    "email": "visitor@example.com"
  },
  "farm": {
    "name": null,
    "area_value": 10,
    "area_unit": "acre",
    "district": "Example District",
    "state": "Tamil Nadu",
    "current_activities": "Mixed plantation"
  },
  "service_interest": "farm_health_audit",
  "message": "Please contact me.",
  "consent": {
    "accepted": true,
    "text_version": "website-privacy-v1"
  }
}
```

Rules:
- `form_type`, service choices and source pages are allowlisted.
- Validate all input on server.
- Apply rate limits and bot controls.
- Do not accept caller-supplied `assigned_to`, internal status, organization ID or privileged fields.
- Persist first; notify asynchronously.
- Return `201` for new submission, `200` for recognized idempotent retry, `400/422` for validation, `429` for rate limit and `5xx` with request ID for unexpected errors.

Response:
```json
{
  "data": {
    "submission_reference": "SUB-2026-000001",
    "status": "received"
  },
  "meta": { "request_id": "uuid" }
}
```

### `GET /functions/v1/public-content`
Purpose: return published CMS content only.
Query examples: `?type=page&slug=services` or `?type=service&slug=farm-health-audit`.
- No draft content.
- No CRM fields.
- Return only allowlisted public fields.
- Use cache headers/ETags.
- Invalid/unpublished slug returns 404 without exposing internal status.

## 4. Internal CRM endpoints

All endpoints below require staff authentication and authorization. These are logical API contracts; implement as Edge Functions or authenticated Supabase queries/RPCs with RLS as approved by the technical lead.

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin-api/v1/dashboard` | Summary metrics |
| GET, POST | `/admin-api/v1/leads` | Search/create lead |
| GET, PATCH | `/admin-api/v1/leads/{id}` | Read/update permitted lead |
| POST | `/admin-api/v1/leads/{id}/assign` | Assign/reassign |
| POST | `/admin-api/v1/leads/{id}/activities` | Add activity |
| GET, POST | `/admin-api/v1/contacts` | Search/create contacts |
| GET, PATCH | `/admin-api/v1/contacts/{id}` | Read/update contact |
| GET, POST | `/admin-api/v1/farms` | Search/create farms |
| GET, PATCH | `/admin-api/v1/farms/{id}` | Read/update farm |
| GET, POST | `/admin-api/v1/audit-requests` | Search/create audit request |
| PATCH | `/admin-api/v1/audit-requests/{id}` | Update permitted fields/status |
| GET, POST | `/admin-api/v1/opportunities` | Search/create opportunity |
| PATCH | `/admin-api/v1/opportunities/{id}` | Update opportunity |
| POST | `/admin-api/v1/opportunities/{id}/convert` | Convert Won opportunity |
| GET, POST | `/admin-api/v1/quotations` | Track quotation versions |
| GET, POST | `/admin-api/v1/tasks` | Search/create tasks |
| PATCH | `/admin-api/v1/tasks/{id}` | Update/complete task |
| GET | `/admin-api/v1/reports/{report_name}` | Authorized report |
| POST | `/admin-api/v1/exports/leads` | Start controlled CSV export |

Use plural resources and consistent semantics in final implementation. Avoid building a generic arbitrary-table API.

## 5. Internal CMS endpoints

| Method | Path | Purpose |
|---|---|---|
| GET, POST | `/admin-api/v1/cms/pages` | List/create page |
| GET, PATCH | `/admin-api/v1/cms/pages/{id}` | Read/update draft |
| POST | `/admin-api/v1/cms/pages/{id}/submit-review` | Submit draft |
| POST | `/admin-api/v1/cms/pages/{id}/publish` | Publish approved revision |
| POST | `/admin-api/v1/cms/pages/{id}/unpublish` | Remove from public API |
| POST | `/admin-api/v1/cms/pages/{id}/restore/{revision_id}` | Restore prior revision as new draft |
| GET, POST | `/admin-api/v1/cms/services` | List/create service |
| PATCH | `/admin-api/v1/cms/services/{id}` | Update service draft |
| GET, POST | `/admin-api/v1/cms/faqs` | List/create FAQs |
| PATCH | `/admin-api/v1/cms/faqs/{id}` | Update FAQ |
| POST | `/admin-api/v1/cms/media` | Request upload / register asset |
| GET | `/admin-api/v1/cms/revisions/{id}` | View authorized revision |

## 6. HTTP status codes

- `200`: successful read/update/idempotent retry.
- `201`: resource created.
- `204`: successful operation with no response body.
- `400`: malformed request.
- `401`: missing/invalid session.
- `403`: authenticated but not authorized.
- `404`: resource unavailable/not found.
- `409`: state conflict, duplicate slug, or invalid transition.
- `422`: valid JSON but business validation failed.
- `429`: rate limited.
- `500/503`: unexpected or temporary server failure.

## 7. API security and reliability

- Verify staff JWT and role for every protected operation.
- RLS remains active for direct Data API access.
- For sensitive actions, use a server-side function with explicit input schema and authorization.
- Do not trust user IDs, role names, ownership fields or organization IDs supplied by browser clients.
- Secret keys never reach browser code.
- Add rate limits, payload-size limits and request timeouts.
- Retry only idempotent operations automatically.
- Use an outbox/job table or equivalent for notifications if delivery reliability requires retries.
- Log status, duration, request ID and error category; avoid logging full form payloads.
