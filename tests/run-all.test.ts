import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  normalizeEmail,
  normalizePhone,
  normalizeSourcePage,
  parseFarmSize,
  sanitizePlainText,
  validateCmsSectionContent,
  validateSafeUrl,
} from '../supabase/functions/_shared/validation.ts';
import { processPublicEnquiry } from '../supabase/functions/_shared/enquiry-core.ts';
import type { EnquiryRepo } from '../supabase/functions/_shared/enquiry-core.ts';
import { getPublicContent } from '../supabase/functions/_shared/cms-core.ts';
import type { PublicContentRepo } from '../supabase/functions/_shared/cms-core.ts';
import { buildLeadsCsv, hasPermission } from '../supabase/functions/_shared/admin-core.ts';

function createInMemoryEnquiryRepo() {
  let seq = 0;
  const contacts: Array<Record<string, unknown>> = [];
  const farms: Array<Record<string, unknown>> = [];
  const farmContacts: Array<Record<string, unknown>> = [];
  const leads: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const activities: Array<Record<string, unknown>> = [];
  const newsletters: Array<Record<string, unknown>> = [];
  const submissions: Array<Record<string, unknown>> = [];
  const notifications: Array<Record<string, unknown>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const repo: EnquiryRepo = {
    async getOrganizationSettings() {
      return {
        organizationId: '00000000-0000-0000-0000-000000000001',
        duplicateWindowHours: 72,
        requireConsentCheckbox: false,
        consentTextVersion: null,
      };
    },
    async findSubmissionByIdempotencyKey(key) {
      return (submissions.find((s) => s.idempotency_key === key) as never) || null;
    },
    async countRecentSubmissionsByIp(ipHash) {
      return submissions.filter((s) => s.ip_hash === ipHash).length;
    },
    async countRecentSubmissionsByEmail(email) {
      return leads.filter((l) => l.email_snapshot === email).length;
    },
    async findMatchingContact(orgId, email, normalizedPhone) {
      const found = contacts.find(
        (c) =>
          c.organization_id === orgId &&
          ((email && c.email === email) || (normalizedPhone && c.normalized_phone === normalizedPhone)),
      );
      return found ? String(found.id) : null;
    },
    async createContact(data) {
      const id = `c-${++seq}`;
      contacts.push({ id, ...data });
      return id;
    },
    async createFarm(data) {
      const id = `f-${++seq}`;
      farms.push({ id, ...data });
      return id;
    },
    async linkFarmContact(orgId, farmId, contactId) {
      farmContacts.push({ organization_id: orgId, farm_id: farmId, contact_id: contactId });
    },
    async findDuplicateLead(orgId, email, normalizedPhone) {
      const found = leads.find(
        (l) =>
          l.organization_id === orgId &&
          ((email && l.email_snapshot === email) || (normalizedPhone && l.normalized_phone_snapshot === normalizedPhone)),
      );
      return found ? String(found.id) : null;
    },
    async createLead(data) {
      const id = `l-${++seq}`;
      const lead_number = `PRK-2026-${String(seq).padStart(6, '0')}`;
      leads.push({ id, lead_number, ...data });
      return { id, lead_number };
    },
    async createAuditRequest(data) {
      const id = `a-${++seq}`;
      const audit_number = `AUD-2026-${String(seq).padStart(6, '0')}`;
      audits.push({ id, audit_number, ...data });
      return { id, audit_number };
    },
    async createInitialFollowUpTask(data) {
      activities.push({ id: `act-${++seq}`, ...data });
    },
    async upsertNewsletterSubscription(data) {
      const existing = newsletters.find((n) => n.email === data.email);
      if (existing) {
        return { id: String(existing.id), subscription_reference: String(existing.subscription_reference), already_subscribed: true };
      }
      const id = `n-${++seq}`;
      const subscription_reference = `NWS-2026-${String(seq).padStart(6, '0')}`;
      newsletters.push({ id, subscription_reference, ...data });
      return { id, subscription_reference, already_subscribed: false };
    },
    async createFormSubmission(data) {
      const submission_reference = `SUB-2026-${String(++seq).padStart(6, '0')}`;
      submissions.push({ submission_reference, ...data });
      return { submission_reference };
    },
    async queueNotification(data) {
      notifications.push(data);
    },
    async writeAuditLog(data) {
      auditLogs.push(data);
    },
  };

  return { repo, contacts, farms, farmContacts, leads, audits, activities, newsletters, submissions, notifications, auditLogs };
}

test('Validation: email, phone, and farm size parsing', () => {
  assert.equal(normalizeEmail('  User@Example.COM '), 'user@example.com');
  assert.equal(normalizeEmail('not-an-email'), null);

  assert.deepEqual(normalizePhone('98843 06922'), { raw: '98843 06922', normalized: '+919884306922' });
  assert.deepEqual(normalizePhone('+1 (415) 555-0199'), { raw: '+1 (415) 555-0199', normalized: '+14155550199' });
  assert.equal(normalizePhone('123'), null);

  assert.deepEqual(parseFarmSize('25 acres'), { raw: '25 acres', areaValue: 25, areaUnit: 'acre' });
  assert.deepEqual(parseFarmSize('12.5 ha'), { raw: '12.5 ha', areaValue: 12.5, areaUnit: 'hectare' });
  // Ambiguous size must NOT guess unit
  assert.deepEqual(parseFarmSize('25-30'), { raw: '25-30', areaValue: null, areaUnit: null });
  assert.deepEqual(parseFarmSize('25'), { raw: '25', areaValue: null, areaUnit: null });
});

test('T-001 & T-003: Valid HOME_ASSESSMENT submission + idempotent retry', async () => {
  const store = createInMemoryEnquiryRepo();
  const key = '11111111-1111-4111-8111-111111111111';
  const ctx = { ipHash: 'ip-1', correlationId: '22222222-2222-4222-8222-222222222222', rateLimitPerHour: 10 };

  const res1 = await processPublicEnquiry(
    {
      form_type: 'HOME_ASSESSMENT',
      idempotency_key: key,
      source_page: '/index.html',
      contact: { full_name: 'Rajan Kumar', phone: '9884306922', email: 'RAJAN@EXAMPLE.COM' },
      farm: { location: 'Madurai, Tamil Nadu', size: '15 acres', current_activities: 'Coconut' },
      service_interest: 'Farm Health Audit',
    },
    store.repo,
    ctx,
  );

  assert.equal(res1.status, 201);
  assert.equal(store.leads.length, 1);
  assert.equal(store.contacts.length, 1);
  assert.equal(store.farms.length, 1);
  assert.equal(store.audits.length, 1);
  assert.equal(store.leads[0].email_snapshot, 'rajan@example.com');

  // Retry with identical idempotency_key must return 200 and create zero duplicates
  const res2 = await processPublicEnquiry(
    {
      form_type: 'HOME_ASSESSMENT',
      idempotency_key: key,
      source_page: '/index.html',
      contact: { full_name: 'Rajan Kumar', phone: '9884306922', email: 'rajan@example.com' },
    },
    store.repo,
    ctx,
  );

  assert.equal(res2.status, 200);
  assert.equal(res2.body?.submission_reference, res1.body?.submission_reference);
  assert.equal(store.leads.length, 1);
  assert.equal(store.submissions.length, 1);
});

test('Public forms mapping: FARM_HEALTH_AUDIT without crop/help, PRAKUT_ONE email-only, NEWSLETTER separated', async () => {
  const store = createInMemoryEnquiryRepo();
  const ctx = { ipHash: 'ip-2', correlationId: '33333333-3333-4333-8333-333333333333', rateLimitPerHour: 10 };

  // 1. auditForm has NO crop or service dropdown
  const auditRes = await processPublicEnquiry(
    {
      form_type: 'FARM_HEALTH_AUDIT',
      idempotency_key: '11111111-1111-4111-8111-111111111112',
      source_page: '/farm-health-audit.html',
      contact: { full_name: 'Anita', phone: '+91 98400 11223', email: 'anita@example.com' },
      farm: { location: 'Coimbatore, Tamil Nadu', size: '30 acres' },
    },
    store.repo,
    ctx,
  );
  assert.equal(auditRes.status, 201);
  assert.equal(store.audits.length, 1);
  assert.equal(store.leads[0].service_interest, 'Farm Health Audit');

  // 2. prakutOneForm is email-only: MUST NOT fabricate name, phone, or farm!
  const pOneRes = await processPublicEnquiry(
    {
      form_type: 'PRAKUT_ONE_INTEREST',
      idempotency_key: '11111111-1111-4111-8111-111111111113',
      source_page: '/prakut-one.html',
      contact: { email: 'tech@farmcorp.in' },
    },
    store.repo,
    ctx,
  );
  assert.equal(pOneRes.status, 201);
  assert.equal(store.leads.length, 2);
  assert.equal(store.leads[1].full_name_snapshot, null);
  assert.equal(store.leads[1].phone_snapshot, null);
  assert.equal(store.leads[1].farm_id, null);
  assert.equal(store.leads[1].service_interest, 'Prakut One');
  assert.equal(store.farms.length, 1); // No farm fabricated

  // 3. footerNewsletterForm must go to newsletter_subscriptions, NOT leads
  const newsRes = await processPublicEnquiry(
    {
      form_type: 'NEWSLETTER_SIGNUP',
      idempotency_key: '11111111-1111-4111-8111-111111111114',
      source_page: '/about.html',
      contact: { email: 'reader@example.com' },
    },
    store.repo,
    ctx,
  );
  assert.equal(newsRes.status, 201);
  assert.equal(newsRes.body?.status, 'subscribed');
  assert.equal(store.newsletters.length, 1);
  assert.equal(store.leads.length, 2); // Unchanged!
});

test('T-002 & T-004: Validation errors, rate limits, honeypot, and explicit captcha rejection', async () => {
  const store = createInMemoryEnquiryRepo();

  const badRes = await processPublicEnquiry(
    {
      form_type: 'CONTACT_FORM',
      idempotency_key: '11111111-1111-4111-8111-111111111115',
      source_page: '/contact.html',
      contact: { full_name: '', phone: '12', email: 'bad' },
    },
    store.repo,
    { ipHash: 'ip-3', correlationId: '44444444-4444-4444-8444-444444444444', rateLimitPerHour: 10 },
  );
  assert.equal(badRes.status, 422);
  assert.equal(store.leads.length, 0);

  // Honeypot short-circuits without saving
  const botRes = await processPublicEnquiry(
    {
      form_type: 'CONTACT_FORM',
      idempotency_key: '11111111-1111-4111-8111-111111111116',
      source_page: '/contact.html',
      website_hp: 'http://spam.example',
      contact: { full_name: 'Bot', phone: '9884306922', email: 'bot@spam.com' },
    },
    store.repo,
    { ipHash: 'ip-3', correlationId: '44444444-4444-4444-8444-444444444445', rateLimitPerHour: 10 },
  );
  assert.equal(botRes.status, 200);
  assert.equal(store.leads.length, 0);

  // Captcha failure is NOT silently swallowed
  const captchaFail = await processPublicEnquiry(
    {
      form_type: 'CONTACT_FORM',
      idempotency_key: '11111111-1111-4111-8111-111111111117',
      source_page: '/contact.html',
      contact: { full_name: 'Visitor', phone: '9884306922', email: 'v@example.com' },
    },
    store.repo,
    {
      ipHash: 'ip-3',
      correlationId: '44444444-4444-4444-8444-444444444446',
      rateLimitPerHour: 10,
      verifyRecaptcha: async () => ({ ok: false, reason: 'Captcha failed' }),
    },
  );
  assert.equal(captchaFail.status, 400);
  assert.equal(store.leads.length, 0);

  // Rate limit triggers 429
  const rateCtx = { ipHash: 'ip-rate', correlationId: '44444444-4444-4444-8444-444444444447', rateLimitPerHour: 1 };
  await processPublicEnquiry(
    {
      form_type: 'PRAKUT_ONE_INTEREST',
      idempotency_key: '11111111-1111-4111-8111-111111111118',
      source_page: '/prakut-one.html',
      contact: { email: 'one@example.com' },
    },
    store.repo,
    rateCtx,
  );
  const limited = await processPublicEnquiry(
    {
      form_type: 'PRAKUT_ONE_INTEREST',
      idempotency_key: '11111111-1111-4111-8111-111111111119',
      source_page: '/prakut-one.html',
      contact: { email: 'two@example.com' },
    },
    store.repo,
    rateCtx,
  );
  assert.equal(limited.status, 429);
});

test('T-005: Notification failure after persistence never rolls back saved lead', async () => {
  const store = createInMemoryEnquiryRepo();
  const res = await processPublicEnquiry(
    {
      form_type: 'CONTACT_FORM',
      idempotency_key: '11111111-1111-4111-8111-111111111120',
      source_page: '/contact.html',
      contact: { full_name: 'Sita', phone: '9884306922', email: 'sita@example.com' },
      service_interest: 'Farm Management',
    },
    store.repo,
    {
      ipHash: 'ip-5',
      correlationId: '55555555-5555-4555-8555-555555555555',
      rateLimitPerHour: 10,
      dispatchNotifications: async () => {
        throw new Error('SMTP gateway down');
      },
    },
  );
  assert.equal(res.status, 201);
  assert.equal(store.leads.length, 1);
  assert.equal(store.submissions.length, 1);
});

test('T-009, T-011, T-019: Public CMS returns published only, computes ETag, rejects XSS/unsafe URLs', async () => {
  const repo: PublicContentRepo = {
    async getPublishedPageBySlug(slug) {
      if (slug !== 'homepage') return null; // draft pages return null -> 404
      return {
        slug: 'homepage',
        route_path: '/index.html',
        title: 'Homepage',
        seo_title: 'Prakut',
        meta_description: 'Desc',
        canonical_url: 'https://prakut.com/index.html',
        og_title: 'Prakut',
        og_description: 'Desc',
        og_image_url: null,
        sections: [{ section_key: 'hero', section_type: 'hero', sort_order: 1, content_json: { heading: 'Published' } }],
        published_at: '2026-12-05T00:00:00Z',
      };
    },
    async getPublishedServiceBySlug() { return null; },
    async listPublishedServices() { return []; },
    async listPublishedFaqs() { return []; },
    async listActiveRedirects() { return []; },
  };

  const pub = await getPublicContent({ type: 'page', slug: 'homepage' }, repo);
  assert.equal(pub.status, 200);
  assert.ok(pub.etag);

  const draft = await getPublicContent({ type: 'page', slug: 'draft-only-page' }, repo);
  assert.equal(draft.status, 404);

  const xssSection = validateCmsSectionContent('hero', {
    heading: '<script>alert(1)</script>Hello',
    primary_cta_url: 'javascript:alert(1)',
  });
  assert.equal(xssSection.valid, false);
  assert.equal(validateSafeUrl('javascript:alert(1)'), false);
  assert.equal(validateSafeUrl('//evil.com'), false);
  assert.equal(validateSafeUrl('farm-health-audit.html'), true);
  assert.equal(sanitizePlainText('<b>Hello</b> <script>x</script>', 100), 'Hello x');
});

test('T-007, T-010, T-016: Role permissions and CSV export masking & formula-injection safety', () => {
  assert.equal(hasPermission(['content_editor'], 'cms.publish'), false);
  assert.equal(hasPermission(['publisher'], 'cms.publish'), true);
  assert.equal(hasPermission(['sales_business_development'], 'admin.users.manage'), false);
  assert.equal(hasPermission(['super_admin'], 'admin.users.manage'), true);

  const csv = buildLeadsCsv(
    [
      {
        lead_number: 'PRK-2026-000001',
        full_name_snapshot: '=CMD|calc',
        phone_snapshot: '+919884306922',
        email_snapshot: 'farmer@example.com',
        source: 'website',
        source_page: '/index.html',
        service_interest: 'Farm Health Audit',
        farm_location_snapshot: 'Chennai',
        farm_size_snapshot: '10 acres',
        current_crop_snapshot: 'Rice',
        status: 'new',
        priority: 'medium',
        created_at: '2026-12-05T00:00:00Z',
      },
    ],
    ['read_only_management'],
  );
  // Phone masked, formula neutralized with leading single quote, and email omitted for read-only role
  assert.ok(csv.includes('"\'+91****922"'));
  assert.ok(csv.includes('"\'=CMD|calc"'));
  assert.ok(!csv.includes('farmer@example.com'));
});

test('Static Security & Regression: Public website files, Admin build, and Migrations integrity', () => {
  const siteDir = path.resolve('prakut.com/prakut.com');
  const appJs = fs.readFileSync(path.join(siteDir, 'app.js'), 'utf8');
  const prakutOneHtml = fs.readFileSync(path.join(siteDir, 'prakut-one.html'), 'utf8');
  const loginHtml = fs.readFileSync(path.join(siteDir, 'login.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(siteDir, 'admin.html'), 'utf8');
  const index1 = fs.readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  const index2 = fs.readFileSync(path.join(siteDir, 'index-2.html'), 'utf8');
  const builtAdminIndex = fs.readFileSync(path.join(siteDir, 'admin/index.html'), 'utf8');

  // Both homepage copies remain intact and identical
  assert.equal(index1, index2);
  // All 7 public pages exist and keep canonical tags
  for (const page of ['index.html', 'index-2.html', 'farm-transformation.html', 'farm-operations.html', 'farm-health-audit.html', 'prakut-one.html', 'about.html', 'contact.html']) {
    const html = fs.readFileSync(path.join(siteDir, page), 'utf8');
    assert.ok(html.includes('<link rel="canonical"'), `${page} missing canonical link`);
    assert.equal(html.includes('admin123'), false, `${page} leaked credentials`);
  }
  // Prakut One input now has name="email"
  assert.match(prakutOneHtml, /id="prakutOneForm"[\s\S]*name="email"/);
  // Legacy PHP write path removed from app.js and zero secret keys
  assert.equal(appJs.includes('api_enquiry.php'), false);
  assert.equal(appJs.includes('service_role'), false);
  assert.equal(appJs.includes('SUPABASE_SECRET_KEY'), false);
  assert.ok(appJs.includes('/functions/v1/public-enquiry'));
  assert.ok(appJs.includes('/functions/v1/public-content'));
  // Hardcoded default credentials removed from login.html & admin.html
  assert.equal(loginHtml.includes('admin123'), false);
  assert.equal(loginHtml.includes('admin@prakut.com'), false);
  assert.equal(adminHtml.includes('api_leads.php'), false);
  assert.ok(builtAdminIndex.includes('Prakut Admin'));

  // Numbered migrations and RLS test exist and cover all core tables
  const rlsSql = fs.readFileSync(path.resolve('supabase/migrations/202612050005_rls_and_grants.sql'), 'utf8');
  for (const tbl of ['leads', 'contacts', 'farms', 'audit_requests', 'opportunities', 'quotations', 'projects', 'activities', 'audit_logs', 'cms_pages', 'cms_revisions']) {
    assert.ok(rlsSql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS on ${tbl}`);
  }
});
