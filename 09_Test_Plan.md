# 09 — Test Plan

## 1. Test levels

- Unit tests: validators, status transitions, calculations, content schema validation.
- Integration tests: Edge Functions, database transactions, notifications, storage permissions.
- RLS tests: allowed and denied CRUD for every exposed table and role.
- End-to-end tests: public website forms, staff login, lead management, CMS publication.
- Regression tests: existing URLs, navigation, metadata, mobile layout and form behaviour.
- Security tests: privilege escalation, IDOR, injection, XSS, rate limits, secret exposure.
- Performance tests: list filtering, dashboard queries, public content cache and form submission.
- Recovery tests: backup restore, migration failure and rollback procedure.

## 2. Critical test cases

| ID | Scenario | Expected result |
|---|---|---|
| T-001 | Submit valid contact form | Submission persists and confirmation appears |
| T-002 | Submit malformed phone/required field missing | Field validation; no invalid lead created |
| T-003 | Retry with same idempotency key | Existing result returned; no duplicate submission |
| T-004 | Send burst of public requests | Rate limit/bot controls activate without server crash |
| T-005 | Force notification failure after save | Lead remains saved; retry/logging available |
| T-006 | Anonymous user queries CRM table | Denied |
| T-007 | Sales user attempts Super Admin role change | Denied and logged |
| T-008 | User guesses another record UUID | RLS denies unauthorized record |
| T-009 | Editor saves draft page | Public endpoint still returns old published revision |
| T-010 | Editor attempts publish without permission | Denied |
| T-011 | Publisher publishes approved revision | Public endpoint serves new published version |
| T-012 | CMS API unavailable | Static fallback works; no broken whole-site render |
| T-013 | Upload disallowed executable/script file | Rejected |
| T-014 | Access private audit report without authorization | Denied; no public URL access |
| T-015 | Convert Won opportunity twice | One project only |
| T-016 | Export lead list | Only permitted records/fields exported; event logged |
| T-017 | Change page slug | Approved redirect rules apply; no redirect loop |
| T-018 | Mobile admin at 360 px width | Core tasks usable without horizontal page overflow |
| T-019 | SQL/XSS payload in text fields | Safely stored/rendered; no execution |
| T-020 | Restore prior CMS revision | Previous content becomes a new draft or approved restored version with audit event |

## 3. Acceptance thresholds

- All P0 and P1 test cases pass before production launch.
- All RLS allow/deny tests pass.
- No open critical/high severity security findings.
- No data loss in form retry/failure tests.
- Product owner approves content rendering and core CRM workflow in staging.
- All public forms, links, SEO metadata and important current URLs are regression-tested.
- Backup/restore procedure is demonstrated and documented.

## 4. Test data

Use synthetic names, phones, emails, farms, reports and quotations. Avoid production personal data. Reset test data between test runs where needed.

## 5. Defect severity

- **P0 Critical:** data exposure, privilege escalation, data loss, production outage — blocks release.
- **P1 High:** core lead capture, login, publish or conversion workflow broken — blocks release.
- **P2 Medium:** workaround exists; release decision by product owner.
- **P3 Low:** cosmetic or minor issue; schedule later.

## 6. Sign-off

QA provides test report and open-defect list. Product owner signs functional acceptance. Technical lead signs security, deployment, backup and operational readiness.
