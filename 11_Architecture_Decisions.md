# 11 — Architecture Decisions and Open Questions

## ADR-001: One internal admin application
**Decision:** One responsive web application with separate CRM and CMS modules.
**Reason:** Shared login, roles, navigation and operational overhead; distinct permissions and data domains remain.
**Consequence:** Module boundaries must be enforced in application routing and backend/database authorization.

## ADR-002: Retain existing public website
**Decision:** Do not rebuild the public website as part of Release 1.
**Reason:** Reduce migration risk and preserve existing design, URLs and SEO.
**Consequence:** Technical discovery must identify which existing content can be connected to CMS APIs and which remains static. Keep safe fallback content.

## ADR-003: Supabase backend
**Decision:** Use Supabase PostgreSQL, Auth, Storage and Edge Functions.
**Reason:** Fits Prakut's preferred backend direction and provides a path to API-connected future applications.
**Consequence:** RLS, grants, function authorization and key management are first-class engineering deliverables.

## ADR-004: Public form writes through server-side function
**Decision:** Public forms call an Edge Function; they do not directly insert into private CRM tables.
**Reason:** Validation, rate limiting, idempotency, source allowlisting, safe notifications and controlled creation of related records.
**Consequence:** Edge Function must be monitored and tested for abuse/failure.

## ADR-005: Published CMS snapshots only
**Decision:** Public content API serves published snapshots only.
**Reason:** Draft isolation, rollback and reliable rendering.
**Consequence:** Revision creation and publishing transaction semantics must be implemented.

## ADR-006: No unrestricted visual builder in Release 1
**Decision:** CMS supports predefined structured section types.
**Reason:** Lower implementation cost and reduced XSS/layout risk.
**Consequence:** New section types require frontend implementation and deployment.

## Open questions requiring owner/technical-lead decision
1. Extend existing `prakut-website` Supabase project or create a separate `prakut-admin-dev/staging/prod` project set?
2. Should the organization model be single-organization now with future multi-tenant support, or true multi-organization from day one?
3. Final role/permission matrix and whether sales users see all leads or only assigned leads.
4. Exact forms and field requirements currently deployed on prakut.com.
5. Which page sections must be CMS-editable in Release 1?
6. Notification channel: email only, or email plus WhatsApp/SMS through a provider?
7. Do quotations need in-app generation or only upload/status tracking in Release 1?
8. Retention and deletion policy for enquiry data and raw submissions.
9. Required backup RPO/RTO and acceptable downtime.
10. Required reporting and export permissions.
11. Final status names and transition rules for leads, audits, opportunities and content.
12. Whether a future central Prakut identity project is in scope now or deferred.
