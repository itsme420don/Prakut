# 07 — Screen Specifications

## 1. Admin application shell

Responsive web app with:
- Left navigation on desktop; collapsible navigation on tablet/mobile.
- Top bar: current module, search (where permitted), notifications, profile/session.
- Breadcrumbs on detail/edit screens.
- Consistent loading, empty, permission-denied and error states.
- No private record values in client-side logs.
- Unsaved-change warning on forms.

Navigation:
- Dashboard
- CRM
  - Leads
  - Contacts
  - Farms
  - Farm Audits
  - Opportunities
  - Quotations/Proposals
  - Tasks & Activities
  - Clients/Projects
  - Reports
- CMS
  - Pages
  - Services
  - FAQs
  - Media Library
  - Revisions/Publishing
- Administration
  - Users & Roles
  - Configuration
  - Audit Log

Menu items are role-filtered, but server and database permissions remain authoritative.

## 2. CRM screens

### CRM-UI-01 Dashboard
Components:
- KPI cards: new leads, due follow-ups, overdue tasks, open opportunities.
- Charts/lists: leads by source/status, upcoming audits, pipeline.
- Date range and owner filters.
Acceptance: each metric has a documented definition; links open filtered records; user sees only permitted data.

### CRM-UI-02 Lead list
Columns: lead ref, name, phone (masked if role policy requires), service, source, status, owner, created date, next follow-up.
Controls: search, filters, sort, pagination, assign, export (permission-gated).
States: loading, no records, no filter results, API error, access denied.

### CRM-UI-03 Lead detail
Sections:
- Contact information
- Farm summary
- Source and consent metadata
- Qualification and status
- Owner and assignment history
- Activities timeline
- Related audit requests/opportunities
- Notes and attachments
Actions: edit, assign, create task, create opportunity, mark disqualified/closed.
Require confirmation for terminal status changes and record reason where required.

### CRM-UI-04 Contact detail
Show contact fields, linked farms, leads, opportunities, activity history and privacy/communication preferences.

### CRM-UI-05 Farm detail
Show area + unit, location, current activities, linked contacts, related leads, audits and projects. Do not show legal/financial data unless explicitly included and authorized.

### CRM-UI-06 Audit request
List view: reference, farm, contact, requested service, appointment, status, assigned auditor.
Detail/edit: scheduling, assignment, status transitions, private report upload, outcome. Display local appointment time.

### CRM-UI-07 Opportunity detail
Show service, linked lead/contact/farm, stage, estimated value, expected close date, owner, next step, activity history, quotation versions and outcome. Won conversion must be a deliberate, confirmed action.

### CRM-UI-08 Tasks
Tabs/filters: My Tasks, Team Tasks (role-gated), Due Today, Overdue, Completed. Support completion and rescheduling with audit history.

## 3. CMS screens

### CMS-UI-01 Pages list
Columns: title, slug, status, last updated, updated by, published revision. Search/filter and create page.

### CMS-UI-02 Page editor
Fields: title, slug, SEO title, meta description, canonical URL, social fields; ordered supported sections with schema-driven inputs. Preview and save draft. Validate before save.

### CMS-UI-03 Preview
Render using the same frontend components as production. Draft access must be authenticated or use a short-lived signed token. No indexing.

### CMS-UI-04 Publish review
Show current published version vs draft summary, validation errors, publisher action, publish/unpublish confirmation and rollback options.

### CMS-UI-05 Services and FAQs
Simple structured forms and ordering controls. Validate duplicate slugs and unsafe URLs.

### CMS-UI-06 Media library
Grid/list, search, upload, preview, alt text, caption, visibility and archive. Private audit documents must never appear in public media search.

## 4. Common form design rules

- Mark required fields clearly.
- Show validation next to the field and at top for long forms.
- Preserve valid user-entered values after validation errors.
- Confirm success with a meaningful reference ID where appropriate.
- Disable duplicate submit while a request is in flight.
- Confirm irreversible/terminal actions.
- Keyboard accessibility and visible focus indicators.
- Responsive tables may become cards on narrow screens; avoid horizontal overflow.
