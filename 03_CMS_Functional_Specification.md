# 03 — CMS Functional Specification

## 1. Objective

Allow authorized staff to update selected public website content without editing website source code, while preserving the existing frontend, URL structure, SEO and visual design.

## 2. Initial public-site content inventory

Use the following as the first CMS migration candidate list:
- Homepage hero and primary calls to action.
- Farm Transformation, Farm Operations and Prakut One/Farm Intelligence navigation and service cards.
- Farm Health Audit sections and related calls to action.
- “Who We Work With” customer segment cards.
- Transformation method/framework sections.
- FAQ entries.
- Footer company links and contact details.
- Footer newsletter/email capture text and form configuration (form processing belongs to CRM/integration, not the CMS itself).

The homepage form currently shows name, phone, email, farm location (district/state), farm size, current crop/activity and service need. Validate the exact live form schema and backend handler during technical discovery.

## 3. Content types

### Page
Fields: `id`, `slug`, `title`, `status`, `seo_title`, `meta_description`, `canonical_url`, `og_title`, `og_description`, `og_image_id`, `published_version_id`, `created_by`, `updated_by`, timestamps.

### Page section
Fields: `id`, `page_id`, `section_type`, `sort_order`, `content_json`, `status`, timestamps.
Supported section types should be an allowlist implemented by the website frontend, e.g.:
- `hero`
- `rich_text`
- `service_cards`
- `image_text`
- `faq_list`
- `testimonial` (only if approved content exists)
- `cta`
- `contact_details`

Do not permit arbitrary JavaScript or unrestricted HTML in content fields. Validate JSON against a schema for each section type.

### Service
Fields: `id`, `slug`, `name`, `summary`, `body/sections`, `hero_media_id`, `cta_label`, `cta_url`, `status`, SEO fields, timestamps.

### FAQ
Fields: `id`, `question`, `answer`, `category`, `sort_order`, `status`, timestamps.

### Media asset
Fields: `id`, `storage_path`, `original_filename`, `mime_type`, `byte_size`, `alt_text`, `caption`, `visibility`, `uploaded_by`, timestamps.
Allow only approved MIME types and file size limits. SVG uploads require sanitization or should be disallowed initially. Store private files in private buckets; public website imagery can use a controlled public bucket.

### Content revision
Store page/content ID, revision number, immutable snapshot, author, created timestamp and change note. Published versions must be reproducible.

### Publishing event
Record content ID, version, action, actor, timestamp, and optional reason.

## 3. Content workflow

States: `draft`, `in_review`, `approved`, `published`, `archived`.
- Editor can create/edit draft.
- Editor submits for review where approval workflow is enabled.
- Publisher approves and publishes.
- Publishing updates the public content API to serve the approved published version.
- Unpublish action removes content from public API but does not erase history.
- Draft changes must never leak to the public API.
- Revisions are immutable; edits create a new revision.
- Publishing and unpublishing require an audit record.

## 4. Existing website integration

- Keep current HTML/CSS/JS and URL routes initially.
- Replace hardcoded text only for agreed editable sections; leave structural components in code.
- Frontend requests published content from a read-only endpoint.
- If the API fails, use a safe fallback: last known static content or a clearly defined error/empty state. Do not render raw API error text.
- Public API returns published fields only. Never expose internal notes, draft versions, editor identities unless intentionally public, storage secrets or CRM data.
- Use cache headers/ETags and invalidate cache after publish.
- Preserve page slugs and metadata. Any slug change requires redirect mapping and approval.
- Do not block the whole public website if the CMS backend is temporarily unavailable.

## 5. CMS screens and behaviours

### Pages list
Search by title/slug; filter by status; show last updated, author and published status; create page; open editor.

### Page editor
Edit title, slug (permission-controlled), SEO fields and section list. Sections can be reordered within supported types. Validate required fields and preview desktop/mobile.

### Preview
Preview a draft using a non-public, authenticated preview token or protected preview route. Never expose draft content via a public predictable URL.

### Media library
Upload, search, preview, edit alt text/caption, copy approved public URL, archive. Check MIME type server-side and use safe storage paths.

### Review/publish
Show diff or revision summary; approve/publish; schedule publishing only if scheduling is implemented and tested. Confirm destructive/unpublish actions.

### FAQs/services
Create, edit, reorder, publish/unpublish. Prevent duplicate slugs and invalid CTA URLs.

## 6. SEO rules

- Each published page should have a unique title and description unless an approved exception exists.
- Canonical URL must use the official domain.
- Social image dimensions/format requirements should be documented by design.
- Public URLs and current metadata should be inventoried before migration.
- CMS changes must not automatically modify robots.txt or sitemap generation without explicit implementation.
- Redirects must avoid loops and open redirects.

## 7. Content security

- Store structured content; escape output on render.
- Do not allow inline scripts or arbitrary CSS from CMS fields.
- Sanitize rich text using an allowlist if rich text is enabled.
- Validate links and media references.
- Maintain revision history and publishing audit logs.
- Require MFA for privileged staff if supported by the selected authentication configuration.
