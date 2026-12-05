# 05 — Prakut Admin User Guide & CMS Publishing Guide

## 1. Signing In
- Visit `/admin/` (or `login.html` which redirects to `/admin/`).
- Sign in using your invited Prakut staff email and password. Public registration is disabled.
- Use **Forgot / Set Password** if you need to reset your credentials or complete an initial invite.

## 2. CRM Workflows
- **Dashboard:** View live counts for new leads (today/week/month), due/overdue follow-ups, open pipeline value, and upcoming farm audits. All timestamps display in **Asia/Kolkata (IST)**.
- **Leads:**
  - Filter by status, service, or search by name, normalized phone, email, or `PRK-` reference.
  - Click a lead to view contact info, farm summary, source/UTM/consent metadata, assignment history, and activity timeline.
  - Only `super_admin` and `crm_manager` can assign/reassign leads, merge duplicate leads, or export CSVs.
  - Marking a lead `disqualified` or `closed_lost` requires a closure reason.
- **Contacts & Farms:** Supports many-to-many links (`farm_contacts`). Farm area stores numeric value + unit while preserving the visitor's original submitted size text.
- **Farm Audits:** Schedule IST appointments, assign auditors, transition status (`requested` -> `contact_pending` -> `scheduled` -> `in_progress` -> `report_pending` -> `completed`), and upload private audit reports (PDF/images) accessible only via short-lived signed URLs.
- **Opportunities & Quotations:** Progress deals through pipeline stages. Recording `lost` requires a loss reason; terminal stages (`won`/`lost`) can only be reopened by `super_admin` or `crm_manager` with a reopen reason. Upload versioned quotation PDFs under **Quotations / Proposals**.
- **Converting Won Opportunities:** Click **Convert to Project** on a Won opportunity and confirm. Conversion is idempotent—clicking twice will never create duplicate client projects.
- **Tasks & Activities:** Track calls, meetings, site visits, notes, follow-ups, and tasks across `My Tasks`, `Team Tasks`, `Due Today`, `Overdue`, and `Completed`.

## 3. CMS Publishing Workflow
- **Draft Editing (`content_editor`, `publisher`, `super_admin`):**
  - Open **CMS -> Pages** and click **Edit / Preview** on any page (`homepage`, `farm-transformation`, `farm-operations`, `farm-health-audit`, `prakut-one`, `about`, `contact`).
  - Edit SEO fields (`seo_title`, `meta_description`, `canonical_url`) and schema-validated JSON sections (`hero`, `cta`, `service_cards`, `rich_text`, `contact_details`).
  - Click **Save Draft** (public website remains unchanged) and use **Authenticated Draft Preview** to review safely.
  - Click **Submit for Review** when ready for a Publisher.
- **Publishing & Rollback (`publisher`, `super_admin`):**
  - Click **Approve & Publish** to create a new immutable snapshot in `cms_revisions` and serve it via `/functions/v1/public-content`.
  - Click **Unpublish** (with reason) to remove a page from the public API without deleting revision history.
  - Open **CMS -> Revisions / Publishing** and click **Restore as Draft** on any historical revision to roll back safely without mutating past revisions.
- **Media Library:** Upload approved public JPG/PNG/WEBP/GIF/PDF files (`cms-public-media`, max 10 MB) with alt text and copy the public URL. Private audit/quotation files must NEVER be uploaded here.
