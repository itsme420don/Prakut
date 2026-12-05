# 06 — Handover, Third-Party Services & Launch Readiness Checklist

## 1. Third-Party Services & Ownership Inventory

| Service | Purpose | Required Owner Account | Current Configuration Status |
|---|---|---|---|
| **Supabase** (PostgreSQL, Auth, Storage, Edge Functions) | Authoritative CRM/CMS database, staff Auth, buckets, public & admin APIs | Prakut-controlled Supabase Org (`dev`, `staging`, `prod` projects) | `supabase/` migrations & functions ready; `.env` & secrets require target project credentials |
| **Static Web Hosting** (e.g. Hostinger) | Hosts `prakut.com` HTML/CSS/JS/assets + built Admin SPA under `/admin/` | Prakut hosting account | Existing HTML/JS updated; `/admin/` built |
| **Google reCAPTCHA Enterprise** (Optional / Configured in site key) | Bot scoring on public enquiry forms | Prakut Google Cloud project | Site key present in legacy `app.js`; server `RECAPTCHA_API_KEY` & `RECAPTCHA_PROJECT_ID` secrets needed to enforce server verification |
| **Transactional Email Provider** (e.g. Resend / SMTP relay) | Internal new-enquiry and assignment notifications via `send-notification` | Prakut-owned domain & provider account | `NOTIFICATION_PROVIDER=disabled` placeholder; outbox table & function ready once API key & recipients are supplied |
| **Google Fonts CDN** | `Fraunces`, `IBM Plex Sans`, `IBM Plex Mono` | Public CDN | Retained on public site & Admin app |

## 2. Configuration Gaps Recorded (No Secrets Invented)
- **Supabase Project Keys:** `prakut.com/prakut.com/app.js` and `apps/admin-web` read configuration from runtime/environment placeholders rather than hardcoding secrets. Configure `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and server-side `SUPABASE_SECRET_KEY` per environment.
- **Legacy PHP/MySQL Cleanup:** Legacy `.php` files and `setup.sql` in `prakut.com/prakut.com/` were preserved on disk as reference/migration evidence and are no longer called by `app.js`, `login.html`, `admin.html`, `crm.html`, or `cms.html`. Inventory and backup any live MySQL rows before removing `.php` files from production web root.
- **HTTrack Mirror Artifacts in Existing HTML:** Original pages contain `<meta property="og:image" content="assets/farm-aerial.html">` (an HTTrack HTML page rather than an image) and `<script src="../www.google.com/recaptcha/enterprise6e1d.js...">`. Left intact to avoid unapproved markup/SEO asset changes; recommend product-owner review to point `og:image` to an actual `.jpg`/`.webp` URL and update the reCAPTCHA script URL if reCAPTCHA Enterprise is enabled in production.

## 3. Pre-Launch Sign-Off Checklist
- [ ] Product owner signs off open decisions in `docs/01_Architecture_and_Permissions.md` Section 4.
- [ ] Separate `staging` and `production` Supabase projects created and migrations `0001`–`0007` applied.
- [ ] `supabase/tests/rls_policy_test.sql` executed and passing in staging Postgres.
- [ ] First Super Admin invited and additional staff accounts provisioned via Admin UI.
- [ ] Public forms (`homeAuditForm`, `contactForm`, `auditForm`, `prakutOneForm`, `footerNewsletterForm`) smoke-tested end-to-end against staging `public-enquiry`.
- [ ] Legacy production MySQL database & Hostinger files backed up before cutover.
