# 10 — Deployment and Handover Checklist

## A. Discovery and inventory
- [ ] Confirm current public website source repository and branch.
- [ ] Confirm hosting provider, deployment method, DNS and SSL.
- [ ] Inventory current pages, URLs, forms, scripts, analytics and SEO metadata.
- [ ] Identify all existing form destinations, mail services and CAPTCHA integrations.
- [ ] Inventory existing Supabase projects, tables, buckets, policies, functions and Auth settings.
- [ ] Export schema and take verified backup before changes.
- [ ] Record current production baseline and rollback method.
- [ ] Confirm whether any real CRM/contact records already exist and who owns them.

## B. Product sign-off
- [ ] PRD approved.
- [ ] CRM pipeline statuses and transitions approved.
- [ ] Public form fields and consent language approved.
- [ ] Service catalogue and source/campaign options approved.
- [ ] Staff roles and access matrix approved.
- [ ] CMS section types and page inventory approved.
- [ ] Data retention/export policy approved.
- [ ] Notification provider, sender, recipients and templates approved.

## C. Engineering
- [ ] Repository created and access reviewed.
- [ ] Separate development, staging and production Supabase projects established.
- [ ] Schema migrations committed to source control.
- [ ] RLS enabled and tested on all exposed tables.
- [ ] Edge Functions implemented with explicit validation and authorization.
- [ ] Storage buckets and policies configured.
- [ ] No secret keys in frontend bundles or repository.
- [ ] Environment variables documented with placeholders.
- [ ] Lint, type-check, unit and integration tests run in CI.
- [ ] Error logging and correlation IDs implemented.
- [ ] Rate limits and bot controls tested.
- [ ] API contracts and schema documentation updated.

## D. Data migration
- [ ] Source data mapped to target entities.
- [ ] Duplicate handling rules documented.
- [ ] Migration dry run completed in staging.
- [ ] Row counts and key relationships reconciled.
- [ ] Spot checks signed off by business owner.
- [ ] Rollback/recovery plan tested.
- [ ] Production migration window and responsible person agreed.

## E. Website integration
- [ ] Current design and critical URLs retained.
- [ ] Contact form tested end-to-end.
- [ ] Farm audit/assessment form tested end-to-end.
- [ ] Other enquiry forms inventoried and tested.
- [ ] Validation, confirmation and error states tested.
- [ ] Notification failure does not lose submission.
- [ ] Published CMS content renders correctly.
- [ ] CMS API failure fallback tested.
- [ ] SEO title, description, canonical, Open Graph and sitemap behaviour verified.
- [ ] Redirects tested for any approved URL changes.
- [ ] Mobile and desktop checks complete.

## F. Security and operations
- [ ] Staff invitation/login/password recovery tested.
- [ ] MFA enabled for privileged roles where supported and approved.
- [ ] RLS negative tests pass.
- [ ] Private documents inaccessible to anonymous visitors.
- [ ] Export and publish actions audited.
- [ ] Backup schedule and retention documented.
- [ ] Restore drill completed.
- [ ] Key rotation and staff offboarding procedure documented.
- [ ] Incident response contact and escalation path defined.

## G. Launch
- [ ] Staging acceptance signed by product owner.
- [ ] No open P0/P1 defects.
- [ ] Production secrets configured through secure secret management.
- [ ] Production migration reviewed and approved.
- [ ] Deployment performed by authorized owner.
- [ ] Smoke tests pass after deployment.
- [ ] Monitoring checked during initial release window.
- [ ] Rollback decision-maker and trigger criteria agreed.

## H. Final handover deliverables
- [ ] Source code in Prakut-controlled repository.
- [ ] Supabase schema migrations and Edge Function source.
- [ ] Environment variable reference (no actual secrets).
- [ ] API and database documentation.
- [ ] UI/UX assets and design source.
- [ ] Test report and known limitations.
- [ ] Deployment/runbook and rollback guide.
- [ ] Backup/restore guide.
- [ ] Admin user guide and CMS publishing guide.
- [ ] Third-party service list and account ownership.
- [ ] License and dependency inventory.
- [ ] Written confirmation of source-code, domain, database and deployment ownership.
