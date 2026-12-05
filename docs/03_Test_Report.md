# 03 — Test Execution Report (`09_Test_Plan.md`)

**Execution Date:** 2026-12-05  
**Environment:** Windows 11, Node.js `v24.15.0`, npm `11.12.1`

## 1. Executed & Verified Checks

### A. Admin Web Type-Check & Production Build (`apps/admin-web`)
- **Command:** `npm run build` (`tsc -b && vite build`)
- **Result:** **PASSED** (exit code `0`)
- **Output:** `dist/index.html` (`0.86 kB`), `dist/assets/index-CosUQ15W.css` (`9.33 kB`), `dist/assets/index-w_vYdgKJ.js` (`523.17 kB`), copied to `prakut.com/prakut.com/admin/`.

### B. Automated Unit, Workflow & Security Suite (`tests/run-all.test.ts`)
- **Command:** `node --test tests\run-all.test.ts`
- **Result:** **8 / 8 PASSED** (`pass 8, fail 0`, duration `354 ms`)
- **Covered Cases:**
  - `T-001` & `T-003`: Valid `HOME_ASSESSMENT` persistence + idempotent retry returning `200` with zero duplicate leads/submissions.
  - Form Mapping: `FARM_HEALTH_AUDIT` without crop/service fields; `PRAKUT_ONE_INTEREST` email-only without fabricating name, phone, or farm; `NEWSLETTER_SIGNUP` isolated in `newsletter_subscriptions`.
  - `T-002` & `T-004`: Field validation (`422`), honeypot short-circuit without CRM write, explicit captcha rejection when verifier fails, IP rate limiting (`429`).
  - `T-005`: Notification dispatch exception after persistence does NOT roll back saved lead/submission.
  - `T-009`, `T-011`, `T-019`: `public-content` returns published snapshots only (`404` on drafts), computes `ETag`, rejects `<script>`, `javascript:`, and open-redirect URLs.
  - `T-007`, `T-010`, `T-016`: Permission matrix denies `content_editor` publish and `sales_business_development` user management; CSV export masks phones for `read_only_management` and neutralizes formula injection.
  - Static Regression & Security: Verified `index.html === index-2.html`, `prakutOneForm` contains `name="email"`, `app.js` uses `/functions/v1/public-enquiry` & `/functions/v1/public-content` with zero `api_enquiry.php` or secret keys, `login.html` & `admin.html` contain zero `admin123` / `admin@prakut.com`, and RLS is enabled on all core tables in `202612050005_rls_and_grants.sql`.

## 2. Checks Requiring Live Supabase Staging Environment (Not Run Locally)
Because Docker Desktop daemon is not running and global `supabase` / `deno` CLIs are not installed in this local workstation, the following staging checks must be run once linked to a live/local Supabase Postgres instance:
1. `supabase db push` / applying migrations `0001`–`0007` to a clean Postgres 15+ instance.
2. Executing `supabase/tests/rls_policy_test.sql` (`psql` / `supabase test db`) against live PostgreSQL roles (`anon`, `authenticated`).
3. Live HTTP E2E tests against deployed Edge Functions (`public-enquiry`, `public-content`, `admin-api`, `send-notification`) and private Storage bucket signed URLs (`T-014`).
4. Cross-browser responsive UI check at `360px` mobile and desktop against live Supabase Auth.
