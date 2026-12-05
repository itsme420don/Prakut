# 01 — Product Requirements Document (PRD)

## 1. Summary

Prakut requires one internal Admin application containing two separately permissioned modules:

- **CRM:** capture, qualify, assign and convert website enquiries into farm audits, opportunities, clients and farm projects.
- **CMS:** manage approved public website content while retaining the current public website and visual identity.

The existing public site at `prakut.com` remains live. Its forms will submit to a controlled server-side endpoint and its editable content will be sourced from approved CMS records through a published read-only API. The public website must not receive access to private CRM records.

## 2. Business context

Prakut provides farm transformation and operational services. The website supports discovery and enquiry for services such as farm assessments/audits, farm operations and farm intelligence. Enquiries may include landowner/contact details, farm size/location, service interest and an assessment request.

The CRM must reflect this lead-to-client process and support multiple farms per contact and multiple enquiries/opportunities over time.


## Website review baseline (public page inspected 20 Oct 2026)

The live homepage currently presents:
- Primary navigation: Farm Transformation, Farm Operations, Prakut One, About and Contact.
- Main positioning: “Your Farm Is An Asset. We Turn It Into A Business.”
- Service groupings: Farm Transformation, Farm Operations and Farm Intelligence.
- Farm Health Audit calls to action, general contact calls to action and a “Tell us about your farm” form.
- Farm assessment form fields visible on the homepage: name, phone, email, farm location (district/state), farm size, current crop/activity and service need.
- A newsletter-style email capture (“Notify me”) appears in the footer.
- FAQ content, target customer segments, transformation framework, service cards and SEO-relevant headings.

Treat this as a public-page inventory, not a complete crawl of every route. Before development, inspect all linked pages and the source repository to inventory the exact current URLs, form names, form handlers, SEO metadata, assets and mobile behaviour. Preserve the existing page URLs and wording unless the product owner approves changes.

## 3. Goals

1. Capture website enquiries reliably and centrally.
2. Reduce missed calls and follow-ups through ownership, tasks and due dates.
3. Track lead sources, qualification, opportunities and outcomes.
4. Track farm audit requests and appointments.
5. Let authorised staff update website content without code changes.
6. Preserve the existing website design and SEO URLs wherever possible.
7. Protect personal information through role-based access, RLS and audit logging.
8. Keep the architecture API-first to support future Prakut systems.

## 4. Success metrics

Initial targets are proposed and must be confirmed by the product owner:
- 100% of valid form submissions are persisted or return an explicit failure.
- 100% of new leads have a source and created timestamp.
- 95%+ of new leads are assigned within the agreed operational SLA.
- No unresolved critical/high security findings at launch.
- Content editor can update a service page and publish it without developer intervention.
- No accidental public exposure of private CRM data.
- At least 90% of release acceptance tests pass, with all P0/P1 tests passing.

## 5. Users and roles

- **Super Admin:** user/role management, configuration, all CRM and CMS access.
- **CRM Manager:** CRM configuration, assignments, pipeline oversight, reports; no access to secrets.
- **Sales/Business Development:** assigned or permitted leads, contacts, farms, activities, opportunities and quotations.
- **Farm Audit/Ops Coordinator:** audit scheduling and operational fields required for assigned audits/projects.
- **Content Editor:** create/edit drafts and upload media; cannot publish unless granted permission.
- **Publisher:** review and publish CMS content.
- **Read-only/Management:** read permitted dashboards and records; cannot mutate data.
- **Public visitor:** no admin access; may read published public content and submit public forms.

Permission design must be explicit. Hiding a menu item is not authorization.

## 6. Scope

### Release 1 — Must have
- Secure staff login and role-based access.
- CRM dashboard, leads, contacts, farms, activities/tasks, audit requests, opportunities and basic quotations tracking.
- Website enquiry intake for contact, assessment/farm audit and relevant service forms.
- Source tracking and duplicate review.
- CMS page/service/FAQ content, media library, draft/preview/publish, SEO fields and revision history.
- Published content read API.
- Notification hooks for new enquiries and assignment.
- Basic reports and CSV export for authorized users.
- Audit logs, backups, environment separation, automated tests and handover.

### Release 1 — Not included unless separately approved
- Visual drag-and-drop page builder.
- Marketing automation journeys and bulk campaigns.
- Accounting, invoicing, payroll or ERP.
- Full farm management workflows (those belong in a separate farm operations product).
- Public customer login/portal.
- Complex proposal generation, e-signatures or payment collection.
- AI lead scoring or predictive analytics.
- Automatic synchronization with third-party CRMs.

## 7. User journeys

### Journey A — public enquiry
Visitor opens a service/contact/audit page → completes form → server validates and rate-limits → stores a submission and CRM lead/contact/farm links as appropriate → shows confirmation → sends internal notification → staff sees lead in CRM → assigns and follows up.

### Journey B — lead conversion
Staff reviews new lead → records qualification → creates/links farm and contact → creates opportunity → records calls/meetings → sends quotation/proposal → marks Won/Lost with reason → on Won, creates client/project record.

### Journey C — content update
Editor edits a draft page/section → previews → submits for review if workflow requires → publisher approves and publishes → published version becomes available to the public website → revision and publishing audit are retained.

## 8. Product principles

- Preserve public URLs and existing site design by default.
- Use stable UUID identifiers.
- Prefer structured content blocks over arbitrary HTML.
- Keep CRM and CMS tables logically separated and independently permissioned.
- Treat all browser input as untrusted.
- Enforce authorization at database/API level.
- Never place Supabase secret/service-role keys in public website JavaScript.
- Use migrations in source control; do not rely on untracked manual production edits.
- Provide clear error messages without leaking secrets or internal stack traces.

## 9. Assumptions and dependencies

- Existing website is currently hosted separately and can be updated to call an API.
- Supabase is the preferred backend platform.
- The product owner will supply final service catalogue, pipeline stages, consent wording, staff roles, notification recipients and brand-approved content.
- A technical discovery must verify current HTML/JS/framework, hosting, forms, DNS, current Supabase projects and any live data.
- Email/SMS provider and sender-domain configuration are to be confirmed.

## 10. Release gates

1. Discovery and data inventory approved.
2. PRD, field definitions and workflows signed off.
3. UI wireframes and permissions matrix approved.
4. Schema and RLS tests pass in development.
5. Public forms pass end-to-end tests in staging.
6. CMS content is rendered correctly on the existing website.
7. Backup and rollback procedures are tested.
8. Product owner signs acceptance and production launch checklist.
