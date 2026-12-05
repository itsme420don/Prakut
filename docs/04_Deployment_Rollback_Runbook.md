# 04 — Deployment, Rollback, Backup & Key-Rotation Runbook

## 1. Environment Separation
Maintain three separate Supabase projects: `prakut-dev`, `prakut-staging`, and `prakut-prod`. Never point development or staging builds to production data.

## 2. Database & Storage Deployment (Apply Migrations BEFORE Code)
1. Link CLI to target project (staging first): `npx supabase link --project-ref <PROJECT_REF>`
2. Push versioned migrations (`supabase/migrations/202612050001` through `202612050007`): `npx supabase db push`
3. Verify RLS policy suite on staging copy: run `supabase/tests/rls_policy_test.sql` inside a transaction (it ends with `ROLLBACK`).
4. Verify Supabase Auth settings:
   - **Disable public email sign-up** (`Enable email signup = OFF`).
   - Configure Site URL and Redirect URLs for `/admin/index.html`.
   - Enable MFA (TOTP) for `super_admin` and `publisher` accounts.

## 3. Edge Function Secrets & Deployment
Set secrets via Supabase CLI or Dashboard (NEVER commit to Git or place in browser JS):
```bash
npx supabase secrets set \
  ALLOWED_ORIGINS="https://prakut.com,https://www.prakut.com" \
  PUBLIC_ENQUIRY_RATE_LIMIT_PER_HOUR="10" \
  NOTIFICATION_PROVIDER="disabled"
```
(When ready for email notifications, set `NOTIFICATION_PROVIDER=resend`, `RESEND_API_KEY=...`, `NOTIFICATION_FROM_EMAIL=...`, `CRM_NOTIFICATION_RECIPIENTS=...`. When enabling server-side reCAPTCHA Enterprise verification, set `RECAPTCHA_PROJECT_ID`, `RECAPTCHA_API_KEY`, `RECAPTCHA_SITE_KEY`.)

Deploy functions:
```bash
npx supabase functions deploy public-enquiry --no-verify-jwt
npx supabase functions deploy public-content --no-verify-jwt
npx supabase functions deploy admin-api
npx supabase functions deploy send-notification
```

## 4. Admin App Build & Public Site Placement (Hostinger / Static Hosting)
1. Create `apps/admin-web/.env.production` (untracked) from `.env.example` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` only.
2. Build Admin app:
   ```bash
   cd apps/admin-web
   npm ci
   npm run build
   ```
3. Copy `apps/admin-web/dist/` contents into `<public_html>/admin/`.
4. Deploy updated static public website files (`prakut.com/prakut.com/*.html`, `styles.css`, `app.js`, `assets/`, `admin/`) **after** taking a full backup of existing production files and legacy MySQL database (`mysqldump`).
5. Configure runtime public config before `app.js` loads (e.g. via a small `<script>window.PRAKUT_CONFIG={supabaseUrl:'...',publishableKey:'...',recaptchaSiteKey:'...'};</script>` or meta tags `prakut-supabase-url` / `prakut-supabase-key` in public pages).
6. **Legacy PHP retirement:** Once verified in staging and production cutover is approved, remove or disable `api_*.php`, `auth.php`, `config.php`, and `includes/` from public web root so legacy unauthenticated/localhost-bypass scripts cannot be invoked.

## 5. First Super Admin Bootstrap
1. Invite the first Super Admin in Supabase Auth Dashboard (`Users -> Invite User`).
2. Insert their `organization_members` and `user_roles` (`super_admin`) rows in SQL Editor once using their `auth.users.id`.
3. Subsequent staff are invited exclusively via **Administration -> Users & Roles** in the Admin app.

## 6. Backup, Restore & Rollback
- **Database backups:** Enable daily automated backups (and PITR on Pro plan). Before any production migration, take a logical dump (`pg_dump` / `supabase db dump`).
- **Restore drill:** Periodically restore latest backup into `prakut-staging` and verify row counts across `leads`, `contacts`, `farms`, `audit_requests`, `opportunities`, `projects`, `cms_revisions`.
- **Rollback:**
  - Public site/Admin static files: restore previous Hostinger archive snapshot.
  - Database: roll back via forward-fix migration or restore pre-release snapshot if schema incompatibility occurred.
  - CMS content rollback: open **CMS -> Revisions / Publishing** and restore a previous immutable revision.

## 7. Key Rotation & Staff Offboarding
- **Staff offboarding:** Set `active = false` in `organization_members` & `profiles`, delete `user_roles`, and ban/delete user in Supabase Auth immediately.
- **Secret rotation:** Rotate `SUPABASE_SECRET_KEY`, `RESEND_API_KEY`, or `RECAPTCHA_API_KEY` in Supabase Secrets and redeploy Edge Functions if any exposure is suspected.
