# 04 — User Stories and Acceptance Criteria

## CRM

### US-CRM-001 — Capture website enquiry
As a business team member, I want website submissions captured automatically so that I do not need to copy data manually.

Acceptance:
- Given a valid form, when submitted, a submission record is saved and linked CRM records are created or matched according to approved rules.
- The visitor receives confirmation only after the submission is safely persisted.
- The submission stores timestamp, form type, source page and allowed campaign metadata.
- Notification failure does not remove the saved record.
- Replaying the same idempotency token does not create a duplicate submission.

### US-CRM-002 — View and filter leads
As a sales user, I want to filter leads by status, source, service and owner.

Acceptance:
- Search supports name, normalized phone, email and lead reference.
- Filters can be combined.
- Pagination is server-side.
- Results include only records the user is authorized to view.
- Empty and error states are clear.

### US-CRM-003 — Assign lead
As a CRM manager, I want to assign a lead to a team member.

Acceptance:
- Only authorized roles can assign/reassign.
- Assignment is saved with actor, old owner, new owner and timestamp.
- The assignee sees the lead after refresh.
- A notification is queued if notifications are enabled.
- Failed notification is visible in logs and does not roll back the assignment.

### US-CRM-004 — Schedule follow-up
As a sales user, I want to create a dated follow-up against a lead.

Acceptance:
- Subject, due date/time, owner and related record are validated.
- Task appears in the owner's task list and dashboard.
- Overdue tasks are calculated consistently.
- Completion captures completed time and actor.

### US-CRM-005 — Manage farms and contacts
As a CRM user, I want to link one contact to multiple farms and enquiries.

Acceptance:
- Existing contact/farm can be linked without duplicating the record.
- Relationship history is visible to authorized users.
- Deleting a linked record is prevented or handled by documented archive rules.
- Farm area and unit are stored explicitly.

### US-CRM-006 — Manage audit request
As an audit coordinator, I want to schedule and track a farm audit.

Acceptance:
- Audit request has a unique reference.
- Appointment status transitions are validated.
- Assigned auditor and appointment details are visible to authorized roles.
- Private reports are not publicly accessible.
- Local times display in Asia/Kolkata while stored timestamps are normalized.

### US-CRM-007 — Convert won opportunity
As a CRM manager, I want to convert a won opportunity to a project without duplicate client records.

Acceptance:
- Only a permitted role can mark an opportunity Won.
- Required fields are validated.
- Conversion is idempotent and cannot create multiple projects on repeated requests.
- Project links back to opportunity, contact and farm.
- Conversion is audited.

### US-CRM-008 — Export records
As an authorized manager, I want to export a filtered lead list.

Acceptance:
- Export respects the same permissions and filters as the screen.
- Export event records actor, timestamp and filter metadata.
- Sensitive fields are omitted unless explicitly authorized.
- Export size limits and rate limits are enforced.

## CMS

### US-CMS-001 — Edit a page
As a content editor, I want to edit page sections without changing source code.

Acceptance:
- Only supported section types are available.
- Fields validate against section schemas.
- Saving creates a draft revision.
- Draft content does not appear in public API responses.
- Existing public content remains unchanged until publication.

### US-CMS-002 — Preview draft
As an editor, I want to preview a draft before publication.

Acceptance:
- Preview requires authorized access or a protected short-lived token.
- Draft content is not indexed by search engines.
- Preview matches the public frontend components.
- Expired or invalid preview token is rejected.

### US-CMS-003 — Publish approved content
As a publisher, I want to publish reviewed content.

Acceptance:
- Only publisher-authorized roles can publish.
- The published version is immutable and revisioned.
- Public API immediately or within the documented cache TTL serves the new version.
- Publishing creates an audit event.
- A rollback can republish a previous revision.

### US-CMS-004 — Manage media
As an editor, I want to upload and reuse images.

Acceptance:
- File type and size are validated server-side.
- Unsafe types are rejected.
- Alt text is supported.
- Private files require authorized access or short-lived signed URLs.
- Public media paths do not reveal private CRM documents.

### US-CMS-005 — Manage SEO metadata
As a publisher, I want to update title, description and social image.

Acceptance:
- Metadata is available to the public frontend only for published pages.
- Canonical URLs are restricted to approved domain rules.
- Duplicate slugs are rejected.
- Slug changes require authorization and redirect handling.

## Security and reliability

### US-SEC-001 — Enforce record authorization
- RLS is enabled on every exposed table.
- Unauthorized read/write attempts are denied in automated tests.
- Admin-only actions are checked server-side and in database policies where applicable.
- A hidden UI control alone never counts as access control.

### US-SEC-002 — Protect secrets
- No Supabase secret key, SMTP password or third-party secret appears in browser bundles, repository, logs or screenshots.
- Public browser clients use only a publishable key with restrictive RLS.
- Secret-key operations run server-side.

### US-REL-001 — Handle service failure
- API errors use a consistent response shape and correlation ID.
- Public website remains usable for static content if CMS API is unavailable.
- Form submission failure is clearly communicated; no false success is shown.

## Definition of Done

A feature is done only when:
- Requirement and acceptance criteria are linked to the task.
- Code review is approved.
- Unit/integration tests pass.
- RLS allow/deny tests pass.
- UI handles loading, empty, success and error states.
- Accessibility and responsive checks are complete.
- No secrets are committed.
- Documentation and migrations are updated.
- Product owner or delegate accepts the feature in staging.
