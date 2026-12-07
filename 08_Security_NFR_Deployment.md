# 08 — Security, Non-Functional Requirements and Deployment

## 1. Supabase architecture

- Supabase PostgreSQL is the source of truth for CRM and CMS data in this release.
- Supabase Auth handles staff sessions.
- Supabase Storage holds media and private business documents.
- Supabase Edge Functions handle public form ingestion, notifications and privileged workflows.
- The public site uses a publishable key only where direct access is deliberately allowed. Public form writes should go through a validated Edge Function.
- Internal admin can use the authenticated Supabase client with RLS for ordinary CRUD, plus Edge Functions for privileged/business-critical operations.
- Keep CRM/CMS tables logically separated. Consider separate schemas and/or separate buckets with explicit grants/policies.
- Do not assume the API key authenticates a staff member. User identity comes from a verified Auth session/JWT and role checks.

## 2. Authentication and authorization

- Staff accounts are invite-only; public sign-up is disabled for admin.
- Enforce session expiration and secure logout.
- MFA is recommended/required for Super Admin and Publisher roles if supported by selected auth settings.
- Role assignment is restricted to Super Admin.
- RLS on every exposed table.
- Role and organization membership checked server-side; do not trust browser-provided role claims unless verified and maintained through approved claims.
- Prevent privilege escalation by blocking users from updating their own role/organization membership.
- Audit user invitations, role changes, deactivation, exports, merges, publish/unpublish and sensitive record changes.

## 3. Secrets and keys

- Browser/public site: project URL + publishable key only.
- Server/Edge Function: secret key or other privileged credentials stored in Supabase secrets/hosting secret manager.
- Never commit secrets to Git, `.env` files tracked by Git, client bundles, issue trackers or logs.
- Rotate credentials after suspected exposure and during staff/vendor offboarding.
- Use separate credentials per environment.
- Current Supabase guidance is moving from legacy `anon`/`service_role` keys to publishable/secret keys; use current supported keys for new implementation and plan safe migration if existing code uses legacy keys.

## 4. Data protection

- Collect only necessary personal data.
- Publish approved privacy notice and consent wording; record the version presented and response where applicable.
- HTTPS for all traffic.
- Private buckets for quotations, proposals, farm audit reports and internal attachments.
- Use short-lived signed URLs after authorization.
- Limit export permissions and log exports.
- Establish retention/deletion and data-subject request handling with the business owner and legal/privacy adviser.
- Avoid storing full raw payloads indefinitely; redact or expire them according to policy.
- Use synthetic data in development and staging.

## 5. Public endpoint controls

- Server-side schema validation and field allowlists.
- Rate limiting by IP/fingerprint and form type, with careful handling of legitimate users behind shared networks.
- Bot protection/CAPTCHA if needed.
- Request size limits, content-type checks and timeouts.
- CORS restricted to approved origins; CORS is not authentication.
- Idempotency for retries.
- Do not trust hidden source, campaign, assigned owner, status or organization fields from browser forms.
- Monitor abuse and unusual submission volume.

## 6. CMS security

- Structured section types; no arbitrary script injection.
- Rich text, if enabled, must be sanitized with an allowlist.
- Validate image type and size; disallow or sanitize SVG.
- Published-content API exposes only published snapshots and approved public media.
- Draft previews are protected and non-indexable.
- Slug changes require redirect handling and cannot create open redirects.

## 7. Non-functional requirements (proposed targets)

- Availability target: define with owner/hosting plan; do not promise an SLA without operational support.
- Common admin list API: p95 under 800 ms for typical filtered requests at expected load, excluding network/client overhead.
- Public content endpoint: cacheable, with agreed cache TTL and publish invalidation.
- Public website static pages should remain usable if CMS API is unavailable.
- Database backup schedule and retention must be selected based on the Supabase plan and business recovery needs.
- RPO/RTO must be approved and tested; do not assume backup availability equals recoverability.
- Browser support: current major versions of Chrome, Safari, Edge and Firefox.
- Responsive widths: mobile 360 px and above, tablet, desktop.
- Accessibility: keyboard navigation, labels, contrast, focus and meaningful errors.
- Audit logs must be append-only to ordinary users and protected from modification.
- All migrations must be repeatable and version-controlled.

## 8. Environments and CI/CD

- Separate development, staging and production Supabase projects.
- Never use production customer data in development by default.
- Source-controlled database migrations and Edge Function code.
- CI checks: lint, type-check, unit tests, schema/RLS tests, build.
- Production deployment requires approved pull request and release checklist.
- Apply database migrations before deploying code that depends on them, with backward-compatible rollout where practical.
- Do not make undocumented manual schema edits in production.
- Keep `.env.example` placeholders only; secrets are injected through secure environment configuration.

## 9. Observability and incident response

- Structured logs with correlation ID, function, status, duration and sanitized error category.
- Alert on repeated form failures, function errors, auth anomalies and backup/deployment failures.
- Document how to rotate keys, disable compromised users, restore data and roll back a release.
- Keep a known-good release and migration rollback/forward-fix plan.
