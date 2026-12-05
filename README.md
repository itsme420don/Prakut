# Prakut CRM & CMS — Developer Documentation Package

**Version:** 1.0  
**Status:** Draft for product-owner review  
**Product:** Prakut internal Admin application (CRM + CMS)  
**Public website:** https://prakut.com/  
**Backend platform:** Supabase (PostgreSQL, Auth, Storage, Edge Functions)  
**Delivery model:** One internal admin application with separate CRM and CMS modules; retain the existing public website and connect its forms/content to the new backend.

## Important implementation note

This is a developer-ready baseline specification, not proof of the current production implementation. Before implementation, the technical lead must inspect the current website source, hosting configuration, existing Supabase projects, DNS, form endpoints, and any existing data. Do not replace production configuration or migrate live data until this discovery and backup step is signed off.

## Package contents

1. `01_Product_Requirements_Document.md` — product goals, scope, users, releases, constraints.
2. `02_CRM_Functional_Specification.md` — CRM modules, workflows, rules and statuses.
3. `03_CMS_Functional_Specification.md` — content model and publishing workflows.
4. `04_User_Stories_Acceptance_Criteria.md` — testable requirements and definition of done.
5. `05_Data_Model.md` — proposed entities, relationships, fields and migration notes.
6. `06_API_Specification.md` — API conventions, endpoints and request/response examples.
7. `07_Screen_Specifications.md` — navigation and screen-level requirements.
8. `08_Security_NFR_Deployment.md` — security, non-functional requirements and deployment.
9. `09_Test_Plan.md` — test coverage, cases and release gates.
10. `10_Deployment_Handover_Checklist.md` — practical handover and launch checklist.
11. `11_Architecture_Decisions.md` — architecture decisions and open questions.
12. `supabase/schema_reference.sql` — illustrative starter schema only; review and convert to numbered migrations before use.

## Product-owner decisions required before build

- Confirm the final CRM pipeline statuses and service catalogue.
- Confirm the required fields on each public form and consent wording with the business/privacy owner.
- Confirm staff roles and whether record access is organization-wide or restricted by assignment.
- Confirm whether quotations and proposals are stored as uploaded documents initially or generated in-app.
- Confirm the current website framework/hosting and whether page content can be rendered from CMS APIs without redesign.
- Confirm whether the existing Supabase project will be extended or a new isolated CRM/CMS project will be created.
- Confirm retention policy, notification recipients, and email provider.

## Recommended repository layout

```text
prakut-admin/
  apps/
    admin-web/              # internal responsive CRM + CMS
  supabase/
    config.toml
    migrations/
    functions/
      public-enquiry/
      send-notification/
      publish-content/
    tests/
  docs/                      # this documentation package
  .env.example               # placeholders only; no real secrets
```

## Sources

The security and deployment recommendations align with current Supabase documentation:
- Row Level Security: https://supabase.com/docs/guides/database/postgres/row-level-security
- Securing the Data API: https://supabase.com/docs/guides/api/securing-your-api
- Deployment: https://supabase.com/docs/guides/deployment
- API key migration guidance: https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys

This package uses a least-privilege model. Public website forms must not be given unrestricted access to internal CRM tables.


## Website review baseline (public page inspected 20 Oct 2026)

The live homepage currently presents:
- Primary navigation: Farm Transformation, Farm Operations, Prakut One, About and Contact.
- Main positioning: “Your Farm Is An Asset. We Turn It Into A Business.”
- Service groupings: Farm Transformation, Farm Operations and Farm Intelligence.
- Farm Health Audit calls to action, general contact calls to action and a “Tell us about your farm” form.
- Farm assessment form fields visible on the homepage: name, phone, email, farm location (district/state), farm size, current crop/activity and service need.
- A newsletter-style email capture (“Notify me”) appears in the footer.
- FAQ content, target customer segments, transformation framework, service cards and SEO-relevant headings.

Treat this as a public-page inventory, not a complete crawl of every route. Before development, inspect all linked pages and the source repository to inventory the exact current URLs, form names, form handlers, SEO metadata, assets and mobile behaviour. Preserve the existing page URLs and wording unless the product owner approves changes.
