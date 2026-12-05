// Core public enquiry ingestion workflow (02_CRM_Functional_Specification.md, 06_API_Specification.md).
// Supports: HOME_ASSESSMENT, CONTACT_FORM, FARM_HEALTH_AUDIT, PRAKUT_ONE_INTEREST, NEWSLETTER_SIGNUP.

import {
  ALLOWED_FORM_TYPES,
  ALLOWED_SERVICE_OPTIONS,
  AUDIT_TRIGGER_SERVICES,
  isValidUuid,
  normalizeEmail,
  normalizePhone,
  normalizeSourcePage,
  parseFarmSize,
  sanitizeCampaign,
  sanitizePlainText,
} from './validation.ts';
import type { PublicFormType } from './validation.ts';

export interface EnquiryInput {
  form_type?: unknown;
  idempotency_key?: unknown;
  source_page?: unknown;
  campaign?: unknown;
  website_hp?: unknown; // honeypot
  recaptcha_token?: unknown;
  contact?: {
    full_name?: unknown;
    phone?: unknown;
    email?: unknown;
  };
  farm?: {
    name?: unknown;
    location?: unknown;
    district?: unknown;
    state?: unknown;
    size?: unknown;
    area_value?: unknown;
    area_unit?: unknown;
    current_activities?: unknown;
  };
  service_interest?: unknown;
  message?: unknown;
  consent?: {
    accepted?: unknown;
    text_version?: unknown;
  };
}

export interface EnquiryRepo {
  getOrganizationSettings(): Promise<{
    organizationId: string;
    duplicateWindowHours: number;
    requireConsentCheckbox: boolean;
    consentTextVersion: string | null;
  }>;
  findSubmissionByIdempotencyKey(idempotencyKey: string): Promise<{
    submission_reference: string;
    processing_status: string;
    lead_id: string | null;
    newsletter_subscription_id: string | null;
  } | null>;
  countRecentSubmissionsByIp(ipHash: string, sinceIso: string): Promise<number>;
  countRecentSubmissionsByEmail(email: string, sinceIso: string): Promise<number>;
  findMatchingContact(orgId: string, email: string | null, normalizedPhone: string | null): Promise<string | null>;
  createContact(data: {
    organization_id: string;
    full_name: string | null;
    phone_raw: string | null;
    normalized_phone: string | null;
    email: string | null;
    notes: string;
  }): Promise<string>;
  createFarm(data: {
    organization_id: string;
    name: string;
    area_value: number | null;
    area_unit: string | null;
    area_raw: string | null;
    address: string | null;
    district: string | null;
    state: string | null;
    current_activities: string | null;
    source: string;
    notes: string | null;
  }): Promise<string>;
  linkFarmContact(orgId: string, farmId: string, contactId: string): Promise<void>;
  findDuplicateLead(orgId: string, email: string | null, normalizedPhone: string | null, sinceIso: string): Promise<string | null>;
  createLead(data: {
    organization_id: string;
    full_name_snapshot: string | null;
    phone_snapshot: string | null;
    normalized_phone_snapshot: string | null;
    email_snapshot: string | null;
    contact_id: string;
    farm_id: string | null;
    source: string;
    source_detail: string;
    source_page: string;
    campaign: Record<string, string> | null;
    form_type: PublicFormType;
    service_interest: string;
    farm_location_snapshot: string | null;
    farm_size_snapshot: string | null;
    current_crop_snapshot: string | null;
    message: string | null;
    duplicate_of: string | null;
    consent_status: 'granted' | 'declined' | 'not_collected';
    consent_text_version: string | null;
    consented_at: string | null;
  }): Promise<{ id: string; lead_number: string }>;
  createAuditRequest(data: {
    organization_id: string;
    lead_id: string;
    contact_id: string;
    farm_id: string | null;
    service_type: string;
    location_notes: string | null;
  }): Promise<{ id: string; audit_number: string }>;
  createInitialFollowUpTask(data: {
    organization_id: string;
    lead_id: string;
    contact_id: string;
    farm_id: string | null;
    subject: string;
    description: string;
    due_at: string;
  }): Promise<void>;
  upsertNewsletterSubscription(data: {
    organization_id: string;
    email: string;
    source_page: string;
    campaign: Record<string, string> | null;
    consent_status: 'granted' | 'declined' | 'not_collected';
    consent_text_version: string | null;
    consented_at: string | null;
  }): Promise<{ id: string; subscription_reference: string; already_subscribed: boolean }>;
  createFormSubmission(data: {
    organization_id: string;
    idempotency_key: string;
    form_type: PublicFormType;
    source_page: string;
    processing_status: 'processed' | 'duplicate_flagged';
    lead_id: string | null;
    newsletter_subscription_id: string | null;
    payload_redacted: Record<string, unknown>;
    ip_hash: string | null;
    correlation_id: string;
  }): Promise<{ submission_reference: string }>;
  queueNotification(data: {
    organization_id: string;
    event_type: string;
    entity_type: string;
    entity_id: string;
    payload_redacted: Record<string, unknown>;
    correlation_id: string;
  }): Promise<void>;
  writeAuditLog(data: {
    organization_id: string;
    action: string;
    entity_type: string;
    entity_id: string | null;
    after_data_redacted: Record<string, unknown>;
    correlation_id: string;
  }): Promise<void>;
}

export interface EnquiryContext {
  ipHash: string | null;
  correlationId: string;
  rateLimitPerHour: number;
  verifyRecaptcha?: (token: string | null, action: string) => Promise<{ ok: boolean; reason?: string }>;
  dispatchNotifications?: () => Promise<void>;
}

export interface EnquiryResult {
  status: number;
  body?: {
    submission_reference: string;
    lead_number?: string;
    audit_number?: string | null;
    subscription_reference?: string;
    status: 'received' | 'duplicate_flagged' | 'subscribed' | 'already_subscribed';
    duplicate_detected?: boolean;
  };
  error?: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}

function splitLocation(location: string): { district: string | null; state: string | null } {
  const parts = location.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { district: parts[0], state: parts.slice(1).join(', ') };
  }
  return { district: parts[0] ?? null, state: null };
}

export async function processPublicEnquiry(
  input: EnquiryInput,
  repo: EnquiryRepo,
  ctx: EnquiryContext,
): Promise<EnquiryResult> {
  // 1. Bot honeypot check: reject/short-circuit silently without polluting CRM tables
  if (typeof input.website_hp === 'string' && input.website_hp.trim().length > 0) {
    return {
      status: 200,
      body: {
        submission_reference: 'SUB-FILTERED',
        status: 'received',
      },
    };
  }

  // 2. Allowlisted form_type & source_page
  const formType = typeof input.form_type === 'string' ? input.form_type.trim() : '';
  if (!ALLOWED_FORM_TYPES.includes(formType as PublicFormType)) {
    return {
      status: 400,
      error: {
        code: 'INVALID_FORM_TYPE',
        message: 'Unsupported public form type.',
        fields: { form_type: 'Form type is not allowlisted.' },
      },
    };
  }
  const typedForm = formType as PublicFormType;

  const sourcePage = normalizeSourcePage(input.source_page);
  if (!sourcePage) {
    return {
      status: 400,
      error: {
        code: 'INVALID_SOURCE_PAGE',
        message: 'Source page is not permitted.',
        fields: { source_page: 'Source page is not allowlisted.' },
      },
    };
  }

  if (!isValidUuid(input.idempotency_key)) {
    return {
      status: 400,
      error: {
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'A valid submission idempotency UUID is required.',
        fields: { idempotency_key: 'Must be a valid UUID.' },
      },
    };
  }
  const idempotencyKey = input.idempotency_key.trim().toLowerCase();

  // 3. Idempotent retry check BEFORE rate limit or insertion
  const existingSub = await repo.findSubmissionByIdempotencyKey(idempotencyKey);
  if (existingSub) {
    return {
      status: 200,
      body: {
        submission_reference: existingSub.submission_reference,
        status: existingSub.newsletter_subscription_id
          ? 'subscribed'
          : (existingSub.processing_status === 'duplicate_flagged' ? 'duplicate_flagged' : 'received'),
      },
    };
  }

  // 4. Optional reCAPTCHA Enterprise verification (never silently swallowed when configured)
  if (ctx.verifyRecaptcha) {
    const token = typeof input.recaptcha_token === 'string' ? input.recaptcha_token.trim() : null;
    const captchaCheck = await ctx.verifyRecaptcha(token, typedForm);
    if (!captchaCheck.ok) {
      return {
        status: 400,
        error: {
          code: 'BOT_VERIFICATION_FAILED',
          message: captchaCheck.reason || 'Security verification failed. Please refresh and try again.',
        },
      };
    }
  }

  // 5. Normalize & validate fields per form type
  const fieldsError: Record<string, string> = {};
  const email = normalizeEmail(input.contact?.email);
  const fullName = sanitizePlainText(input.contact?.full_name, 150) || null;
  const phoneParsed = normalizePhone(input.contact?.phone);
  const campaign = sanitizeCampaign(input.campaign);

  if (typedForm === 'PRAKUT_ONE_INTEREST' || typedForm === 'NEWSLETTER_SIGNUP') {
    if (!email) {
      fieldsError.email = 'Please provide a valid email address.';
    }
  } else {
    if (!fullName) fieldsError.name = 'Please enter your name.';
    if (!phoneParsed) fieldsError.phone = 'Please enter a valid phone number (7-15 digits).';
    if (!email) fieldsError.email = 'Please enter a valid email address.';
  }

  const orgSettings = await repo.getOrganizationSettings();
  const consentAccepted = input.consent?.accepted === true;
  const consentVersion = sanitizePlainText(input.consent?.text_version, 60) || orgSettings.consentTextVersion || null;
  if (orgSettings.requireConsentCheckbox && !consentAccepted) {
    fieldsError.consent = 'Please confirm consent before submitting.';
  }

  // Validate service_interest against server allowlist
  let serviceInterest = sanitizePlainText(input.service_interest, 120);
  if (typedForm === 'FARM_HEALTH_AUDIT') {
    serviceInterest = 'Farm Health Audit';
  } else if (typedForm === 'PRAKUT_ONE_INTEREST') {
    serviceInterest = 'Prakut One';
  } else if (typedForm === 'NEWSLETTER_SIGNUP') {
    serviceInterest = 'Newsletter';
  } else {
    if (!serviceInterest) {
      serviceInterest = 'Farm Health Audit';
    } else if (!ALLOWED_SERVICE_OPTIONS.includes(serviceInterest as (typeof ALLOWED_SERVICE_OPTIONS)[number])) {
      fieldsError.service_interest = 'Selected service option is not valid.';
    }
  }

  if (Object.keys(fieldsError).length > 0) {
    return {
      status: 422,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Please review the highlighted fields.',
        fields: fieldsError,
      },
    };
  }

  // 6. Rate limiting by IP hash & email (last 1 hour)
  const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  if (ctx.ipHash) {
    const ipCount = await repo.countRecentSubmissionsByIp(ctx.ipHash, oneHourAgo);
    if (ipCount >= ctx.rateLimitPerHour) {
      return {
        status: 429,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many submissions from your network. Please try again later or call +91 98843 06922.',
        },
      };
    }
  }
  if (email) {
    const emailCount = await repo.countRecentSubmissionsByEmail(email, oneHourAgo);
    if (emailCount >= Math.max(5, Math.floor(ctx.rateLimitPerHour / 2))) {
      return {
        status: 429,
        error: {
          code: 'RATE_LIMITED',
          message: 'Submission limit reached for this email address. Please try again later.',
        },
      };
    }
  }

  const consentStatus: 'granted' | 'declined' | 'not_collected' =
    input.consent?.accepted === true
      ? 'granted'
      : (input.consent?.accepted === false ? 'declined' : 'not_collected');
  const consentedAt = consentStatus === 'granted' ? new Date().toISOString() : null;

  // 7. Handle Newsletter separately (does NOT pollute leads pipeline)
  if (typedForm === 'NEWSLETTER_SIGNUP' && email) {
    const sub = await repo.upsertNewsletterSubscription({
      organization_id: orgSettings.organizationId,
      email,
      source_page: sourcePage,
      campaign,
      consent_status: consentStatus,
      consent_text_version: consentVersion,
      consented_at: consentedAt,
    });

    const receipt = await repo.createFormSubmission({
      organization_id: orgSettings.organizationId,
      idempotency_key: idempotencyKey,
      form_type: typedForm,
      source_page: sourcePage,
      processing_status: 'processed',
      lead_id: null,
      newsletter_subscription_id: sub.id,
      payload_redacted: { email_domain: email.split('@')[1] ?? 'unknown', source_page: sourcePage },
      ip_hash: ctx.ipHash,
      correlation_id: ctx.correlationId,
    });

    await repo.writeAuditLog({
      organization_id: orgSettings.organizationId,
      action: 'NEWSLETTER_SIGNUP',
      entity_type: 'newsletter_subscription',
      entity_id: sub.id,
      after_data_redacted: { subscription_reference: sub.subscription_reference, source_page: sourcePage },
      correlation_id: ctx.correlationId,
    });

    return {
      status: sub.already_subscribed ? 200 : 201,
      body: {
        submission_reference: receipt.submission_reference,
        subscription_reference: sub.subscription_reference,
        status: sub.already_subscribed ? 'already_subscribed' : 'subscribed',
      },
    };
  }

  // 8. Parse farm data safely (never fabricate farm for Prakut One or empty location/size/crop)
  const rawLocation = sanitizePlainText(input.farm?.location, 200) || null;
  const rawSizeInput = typeof input.farm?.size === 'string'
    ? input.farm.size
    : (input.farm?.area_value != null && input.farm?.area_unit
      ? `${input.farm.area_value} ${input.farm.area_unit}`
      : '');
  const parsedSize = parseFarmSize(rawSizeInput);
  const rawCrop = sanitizePlainText(input.farm?.current_activities, 250) || null;
  const message = sanitizePlainText(input.message, 2000) || null;

  // Find or create Contact without fabricating name/phone
  let contactId = await repo.findMatchingContact(
    orgSettings.organizationId,
    email,
    phoneParsed?.normalized ?? null,
  );
  if (!contactId) {
    contactId = await repo.createContact({
      organization_id: orgSettings.organizationId,
      full_name: fullName,
      phone_raw: phoneParsed?.raw ?? null,
      normalized_phone: phoneParsed?.normalized ?? null,
      email,
      notes: `Captured via ${sourcePage} (${typedForm})`,
    });
  }

  // Create Farm ONLY when farm details were provided (never fabricate for email-only Prakut One)
  let farmId: string | null = null;
  if (typedForm !== 'PRAKUT_ONE_INTEREST' && (rawLocation || parsedSize || rawCrop)) {
    const loc = rawLocation ? splitLocation(rawLocation) : { district: null, state: null };
    const district = sanitizePlainText(input.farm?.district, 100) || loc.district;
    const state = sanitizePlainText(input.farm?.state, 100) || loc.state;
    const farmName = sanitizePlainText(input.farm?.name, 150)
      || `${fullName ?? 'Contact'}'s Farm${rawLocation ? ` (${rawLocation})` : ''}`;

    farmId = await repo.createFarm({
      organization_id: orgSettings.organizationId,
      name: farmName,
      area_value: parsedSize?.areaValue ?? null,
      area_unit: parsedSize?.areaUnit ?? null,
      area_raw: parsedSize?.raw ?? null,
      address: rawLocation,
      district,
      state,
      current_activities: rawCrop,
      source: 'website',
      notes: parsedSize?.raw ? `Submitted farm size: ${parsedSize.raw}` : null,
    });

    await repo.linkFarmContact(orgSettings.organizationId, farmId, contactId);
  }

  // Duplicate detection within configured window (flags possible duplicate, never discards!)
  const dupSince = new Date(Date.now() - orgSettings.duplicateWindowHours * 3600 * 1000).toISOString();
  const duplicateOf = await repo.findDuplicateLead(
    orgSettings.organizationId,
    email,
    phoneParsed?.normalized ?? null,
    dupSince,
  );

  const lead = await repo.createLead({
    organization_id: orgSettings.organizationId,
    full_name_snapshot: fullName,
    phone_snapshot: phoneParsed?.raw ?? null,
    normalized_phone_snapshot: phoneParsed?.normalized ?? null,
    email_snapshot: email,
    contact_id: contactId,
    farm_id: farmId,
    source: 'website',
    source_detail: typedForm,
    source_page: sourcePage,
    campaign,
    form_type: typedForm,
    service_interest: serviceInterest,
    farm_location_snapshot: rawLocation,
    farm_size_snapshot: parsedSize?.raw ?? null,
    current_crop_snapshot: rawCrop,
    message,
    duplicate_of: duplicateOf,
    consent_status: consentStatus,
    consent_text_version: consentVersion,
    consented_at: consentedAt,
  });

  // Create audit request when form is FARM_HEALTH_AUDIT or selected service requires one
  let auditNumber: string | null = null;
  if (typedForm === 'FARM_HEALTH_AUDIT' || AUDIT_TRIGGER_SERVICES.has(serviceInterest)) {
    const audit = await repo.createAuditRequest({
      organization_id: orgSettings.organizationId,
      lead_id: lead.id,
      contact_id: contactId,
      farm_id: farmId,
      service_type: serviceInterest,
      location_notes: [rawLocation, parsedSize?.raw].filter(Boolean).join(' | ') || null,
    });
    auditNumber = audit.audit_number;
  }

  // Create initial follow-up task for actionable enquiries
  if (typedForm !== 'PRAKUT_ONE_INTEREST') {
    const due = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    await repo.createInitialFollowUpTask({
      organization_id: orgSettings.organizationId,
      lead_id: lead.id,
      contact_id: contactId,
      farm_id: farmId,
      subject: `Initial follow-up: ${fullName ?? email}`,
      description: `Website ${typedForm} enquiry (${lead.lead_number}) for ${serviceInterest}.`,
      due_at: due,
    });
  }

  const submission = await repo.createFormSubmission({
    organization_id: orgSettings.organizationId,
    idempotency_key: idempotencyKey,
    form_type: typedForm,
    source_page: sourcePage,
    processing_status: duplicateOf ? 'duplicate_flagged' : 'processed',
    lead_id: lead.id,
    newsletter_subscription_id: null,
    payload_redacted: {
      form_type: typedForm,
      source_page: sourcePage,
      service_interest: serviceInterest,
      has_farm_details: Boolean(farmId),
      duplicate_flagged: Boolean(duplicateOf),
    },
    ip_hash: ctx.ipHash,
    correlation_id: ctx.correlationId,
  });

  await repo.writeAuditLog({
    organization_id: orgSettings.organizationId,
    action: 'PUBLIC_ENQUIRY_CREATED',
    entity_type: 'lead',
    entity_id: lead.id,
    after_data_redacted: {
      lead_number: lead.lead_number,
      submission_reference: submission.submission_reference,
      form_type: typedForm,
      duplicate_flagged: Boolean(duplicateOf),
    },
    correlation_id: ctx.correlationId,
  });

  // Queue notification & attempt async dispatch — NEVER fail or roll back saved lead if notification fails!
  try {
    await repo.queueNotification({
      organization_id: orgSettings.organizationId,
      event_type: 'NEW_WEBSITE_ENQUIRY',
      entity_type: 'lead',
      entity_id: lead.id,
      payload_redacted: {
        lead_number: lead.lead_number,
        audit_number: auditNumber,
        service_interest: serviceInterest,
        source_page: sourcePage,
      },
      correlation_id: ctx.correlationId,
    });
    if (ctx.dispatchNotifications) {
      await ctx.dispatchNotifications();
    }
  } catch (notifyErr) {
    // Isolated: logged cleanly without full payload or rolling back durable persistence
    console.error('[public-enquiry] Notification dispatch error (non-fatal):', String(notifyErr));
  }

  return {
    status: 201,
    body: {
      submission_reference: submission.submission_reference,
      lead_number: lead.lead_number,
      audit_number: auditNumber,
      status: duplicateOf ? 'duplicate_flagged' : 'received',
      duplicate_detected: Boolean(duplicateOf),
    },
  };
}
