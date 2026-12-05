# Phase 0 — Current-State Discovery Report & Requirements-to-File Mapping

**Date:** 2026-12-05  
**Scope:** Existing public website and legacy PHP/MySQL CRM+CMS prototype under `prakut.com/prakut.com/` mapped against the Prakut CRM+CMS requirement baseline (`01`–`11`, `README.md`).

---

## 1. Confirmed Facts (Inspected Files & Evidence)

### 1.1 Public Website Routes & HTML Pages
All public pages are static multi-page HTML files sharing `styles.css`, `app.js`, Google Fonts (`Fraunces`, `IBM Plex Sans`, `IBM Plex Mono`), and `@supabase/supabase-js@2` CDN script:
- `index.html` and `index-2.html` — byte-for-byte identical homepage copies (`32,789` bytes). Brand logo anchor `<a class="nav__brand" href="index-2.html">` points to `index-2.html`, while `<link rel="canonical" href="index.html">` and `og:url` point to `index.html`. Both must remain functional.
- `farm-transformation.html` — Farm Transformation pillar page (6 offerings + Diagnose/Design stepper).
- `farm-operations.html` — Farm Operations pillar page (8 offerings + Execute/Grow stepper + 4-item checklist).
- `farm-health-audit.html` — Farm Health Audit page (`#audit-form`, 9 assessment tags, 8 deliverables, paid-audit rationale).
- `prakut-one.html` — Prakut One platform overview (6 offerings, philosophy flow, `#interest` email-only capture).
- `about.html` — Company overview (Prakut Lens, Our Story, 5 disciplines, Philosophy).
- `contact.html` — Contact page (`#contactForm` + WhatsApp/Instagram/LinkedIn direct contact links).

### 1.2 Public Forms Inventory (`app.js` + HTML)
| Form ID | Page(s) | Exact Input `name` Attributes | Current Submit Target | Confirmed Bugs / Gaps |
|---|---|---|---|---|
| `homeAuditForm` | `index.html`, `index-2.html` | `name`, `phone`, `email`, `location`, `size`, `crop`, `help` (`select` options: `Farm Health Audit`, `Farm Management`, `Farm Development`, `Revenue Growth`, `Farm Due Diligence`, `Other`) | `POST api_enquiry.php` (`HOME_ASSESSMENT`) | No idempotency key; silently swallows reCAPTCHA errors (`catch (e) {}`); writes to PHP/MySQL instead of Supabase Edge Function; lacks consent collection UI/metadata. |
| `contactForm` | `contact.html` | `name`, `phone`, `email`, `location`, `size`, `crop`, `help` (same 6 options), `message` | `POST api_enquiry.php` (`CONTACT_FORM`) | Same as above. |
| `auditForm` | `farm-health-audit.html` | `name`, `phone`, `email`, `location`, `size` | `POST api_enquiry.php` (`FARM_HEALTH_AUDIT`) | Same as above; no `crop` or `help` fields (must NOT require them). |
| `prakutOneForm` | `prakut-one.html` | `<input type="email" placeholder="Your email" required>` (**missing `name="email"`**) | `POST api_enquiry.php` (`PRAKUT_ONE_INTEREST`) | `collectFormData()` returns `{}` because input has no `name`; `api_enquiry.php` rejects because it requires `name`, `phone`, `email`. |
| `footerNewsletterForm` | Footer across all 7 public pages | `email` | `POST api_enquiry.php` (`NEWSLETTER_SIGNUP`) | `app.js` sends `fields: { email }`, but `api_enquiry.php` reads `$data->email` at top-level; also pollutes `leads` table instead of a dedicated table. |

### 1.3 Partial / Legacy Supabase & reCAPTCHA Setup in `app.js`
- `app.js` lines 1–4 contain `PRAKUT_SUPABASE_URL = 'https://pkzlfqyyaqxbngamxmks.supabase.co/'`, `PRAKUT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_j8rA90ajaAMUhPPlFm9TVA_Okno_2Tt'`, `PRAKUT_RECAPTCHA_SITE_KEY = '6LcXs4stAAAAAGRsILEZ32u40VVVaULr95B6EpV_'`, and `PRAKUT_FORM_FUNCTION = 'submit-contact-form'`.
- `initializeSupabase()` initializes `prakutSupabase`, **but `submitPrakutForm()` never calls Supabase**—it still `fetch('api_enquiry.php', ...)`!
- All 7 public HTML pages reference `<script src="../www.google.com/recaptcha/enterprise6e1d.js?render=...">` which is a broken HTTrack relative path and fails locally.
- All 7 public HTML pages have `<meta property="og:image" content="assets/farm-aerial.html">` where `assets/farm-aerial.html` is an HTTrack HTML error page (whereas `assets/farm-aerial-2.html` is a valid WebP image served via `<img>`).

### 1.4 Legacy PHP/MySQL Implementation (`setup.sql`, `api_*.php`, `auth.php`, `admin.html`, `login.html`)
- `setup.sql` defines 9 MySQL tables: `users`, `contacts`, `farms`, `leads`, `audit_requests`, `opportunities`, `activities`, `website_content`, `audit_logs`.
- **Missing table in `setup.sql`:** `api_services.php` queries a `services` table (`SELECT * FROM services...`) that is NOT defined in `setup.sql`.
- **Unsafe reference generation:** `api_enquiry.php` and `api_opportunities.php` use `SELECT COUNT(*) + 1`, which is vulnerable to race conditions/duplicates under concurrency.
- **Critical security flaws in legacy admin/PHP:**
  - `login.html` pre-fills `admin@prakut.com` / `admin123` and displays them in `.hint-box`.
  - `config.php` hardcodes a fallback `JWT_SECRET` (`prakut_crm_cms_super_secret_jwt_key_2026_9884306922`).
  - `includes/auth_helpers.php` implements custom HMAC tokens and **bypasses authentication completely on `localhost`/`127.0.0.1`** (`if ($isLocal && $requireAdmin) return admin`).
  - `includes/db.php` sets `Access-Control-Allow-Origin: *`.
  - `admin.html` (1,793 lines) is a single-file vanilla JS console coupled directly to `api_*.php`, with no RLS, no role-based permissions, no revision history/review workflow, no quotations/projects/tasks screens, and `window.location.href = api_leads.php?action=export` without auth header.
  - `crm.html` and `cms.html` redirect to `admin.html?module=crm` and `admin.html?module=cms`.

### 1.5 Environment & Tooling Confirmed
- Node.js `v24.15.0`, npm `11.12.1`, Python `3.11.9`, Docker `29.6.1` (daemon currently not running), Git `2.56.0`. Global `supabase` and `deno` binaries are not installed.
- `supabase/schema_reference.sql` mentioned in `README.md` does NOT exist in the archive.

---

## 2. Implementation Assumptions (Documented)
1. **Single-organization R1 with multi-org-ready schema:** All business tables carry `organization_id` defaulting to the single seeded Prakut organization, keeping RLS and schema ready for future isolation without exposing a multi-org management UI.
2. **Existing Supabase credentials in `app.js`:** We must NOT embed hardcoded production secrets or assume live Supabase connectivity without verification. Public config in `prakut.com/prakut.com/` will support runtime environment/config injection with safe fallback to static site content and clear configuration placeholders in `.env.example`.
3. **Admin App Delivery:** Because `admin.html` has no component framework or build pipeline, we will build a dedicated TypeScript + React + Vite application under `apps/admin-web/` (preserving Prakut's deep green `#13221B` / `#1B7D3C`, sage `#A8D5BA`, off-white `#F5F7F4`, soil `#5D3A1A`, and `Fraunces` / `IBM Plex Sans` / `IBM Plex Mono` identity) that compiles to a static bundle deployable alongside the public site (e.g. `/admin/`), while sanitizing `login.html`, `admin.html`, `crm.html`, and `cms.html` to remove hardcoded credentials and redirect cleanly without calling legacy PHP.
4. **Legacy PHP files:** Retained untouched as reference/migration evidence (not executed in target architecture, not deleted without owner authorization).
5. **Additive entities:** `newsletter_subscriptions` (dedicated table so newsletter signups do not pollute `leads`), `notification_outbox` (for async email/SMS retries without rolling back lead persistence), and `cms_redirects` (for safe slug change redirects).

---

## 3. Product-Owner Decisions Required (Not Invented)
1. **Canonical homepage URL:** Confirm whether `index.html` or `index-2.html` is the live primary entry point (currently brand links point to `index-2.html` while canonical points to `index.html`). Both remain working.
2. **Consent wording & requirement:** Provide approved privacy notice URL, consent checkbox copy, and version string (`consent_text_version`) per public form. Currently public forms do not display a consent checkbox; backend supports optional/configurable consent metadata when presented.
3. **Sales visibility scope:** Confirm whether `sales_business_development` sees only assigned/created leads & opportunities (implemented as the secure default) or organization-wide leads.
4. **Pipeline probability defaults & SLAs:** Confirm stage-to-probability defaults (current configurable defaults in `organization_settings`), lead assignment SLA hours, and data retention/erasure periods for `form_submissions`.
5. **Notification provider & recipients:** Confirm email/WhatsApp/SMS provider (e.g., Resend/Postmark/SMTP), sender domain, and recipient addresses for new enquiries and lead assignments.
6. **Service catalogue & pricing/tax rules:** Confirm final service options beyond the 6 existing dropdown options (`Farm Health Audit`, `Farm Management`, `Farm Development`, `Revenue Growth`, `Farm Due Diligence`, `Other`) and whether quotations require tax/discount breakdown fields in Release 1.
7. **MFA policy:** Confirm whether MFA is mandatory for `super_admin` and `publisher` in Supabase Auth production settings.
8. **reCAPTCHA Enterprise configuration:** Confirm whether `PRAKUT_RECAPTCHA_SITE_KEY` is active for production domain `prakut.com` and supply server-side verification key in Supabase secrets; until configured, Edge Function uses honeypot + IP/email rate limiting + origin allowlist + payload validation.

---

## 4. Requirements-to-File Mapping

| Requirement Area | Source Docs | Target Files |
|---|---|---|
| Schema, Constraints, Indexes, Sequences | `05_Data_Model.md`, `02`, `03` | `supabase/migrations/202612050001_identity_and_rbac.sql`, `202612050002_crm_schema.sql`, `202612050003_cms_schema.sql`, `202612050004_functions_triggers_seed.sql` |
| RLS Policies & Grants | `05_Data_Model.md`, `08_Security_NFR_Deployment.md` | `supabase/migrations/202612050005_rls_and_grants.sql`, `202612050006_storage_buckets_policies.sql` |
| RLS & Data Policy Tests | `09_Test_Plan.md` | `supabase/tests/rls_policy_test.sql`, `tests/integration/rls-and-workflows.test.ts` |
| Public Enquiry Edge Function | `06_API_Specification.md`, `02`, `08` | `supabase/functions/public-enquiry/index.ts`, `supabase/functions/_shared/enquiry-core.ts` |
| Public Content Edge Function | `06_API_Specification.md`, `03`, `08` | `supabase/functions/public-content/index.ts`, `supabase/functions/_shared/cms-core.ts` |
| Internal Admin Privileged APIs | `06_API_Specification.md`, `02`, `03` | `supabase/functions/admin-api/index.ts`, `supabase/functions/send-notification/index.ts` |
| Shared Validation & Security | `08_Security_NFR_Deployment.md` | `supabase/functions/_shared/validation.ts`, `supabase/functions/_shared/cors.ts`, `supabase/functions/_shared/auth.ts` |
| Internal Admin App (CRM + CMS + Admin) | `07_Screen_Specifications.md`, `02`, `03`, `04` | `apps/admin-web/src/**` |
| Public Website Connection & Fallback | `01`, `03`, `04` | `prakut.com/prakut.com/app.js`, `prakut.com/prakut.com/prakut-one.html`, `prakut.com/prakut.com/*.html`, `prakut.com/prakut.com/styles.css` |
| Legacy Credential Cleanup | `08_Security_NFR_Deployment.md` | `prakut.com/prakut.com/login.html`, `admin.html`, `crm.html`, `cms.html` |
| Handover, Security, Runbooks, Test Report | `09`, `10`, `11` | `docs/01_Architecture_and_Permissions.md`, `docs/02_API_Contracts.md`, `docs/03_Test_Report.md`, `docs/04_Deployment_Rollback_Runbook.md`, `docs/05_Admin_and_CMS_User_Guide.md`, `docs/06_Handover_and_Third_Party_Checklist.md`, `.env.example` |
