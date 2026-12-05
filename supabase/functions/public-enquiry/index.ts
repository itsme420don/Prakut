// Supabase Edge Function: POST /functions/v1/public-enquiry
// Authoritative public write endpoint for all Prakut public website forms.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { buildCorsHeaders, getAllowedOrigins, isOriginAllowed } from '../_shared/cors.ts';
import { processPublicEnquiry } from '../_shared/enquiry-core.ts';
import type { EnquiryInput, EnquiryRepo } from '../_shared/enquiry-core.ts';
import { jsonError, jsonSuccess } from '../_shared/response.ts';

const MAX_PAYLOAD_BYTES = 32 * 1024; // 32 KB limit

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function verifyRecaptchaEnterprise(
  token: string | null,
  action: string,
): Promise<{ ok: boolean; reason?: string }> {
  const apiKey = Deno.env.get('RECAPTCHA_API_KEY');
  const projectId = Deno.env.get('RECAPTCHA_PROJECT_ID');
  const siteKey = Deno.env.get('VITE_RECAPTCHA_SITE_KEY') || Deno.env.get('RECAPTCHA_SITE_KEY');

  // If server-side reCAPTCHA verification is not configured, record gap via server log and rely on honeypot + rate limits
  if (!apiKey || !projectId || !siteKey) {
    return { ok: true };
  }

  if (!token) {
    return { ok: false, reason: 'Security verification token is missing.' };
  }

  const endpoint = `https://recaptchaenterprise.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/assessments?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: { token, siteKey, expectedAction: action },
    }),
  });

  if (!res.ok) {
    return { ok: false, reason: 'Bot verification service returned an error.' };
  }

  const json = await res.json();
  const minScore = Number(Deno.env.get('RECAPTCHA_MIN_SCORE') || '0.5');
  const valid = json?.tokenProperties?.valid === true;
  const score = Number(json?.riskAnalysis?.score ?? 0);
  if (!valid || score < minScore) {
    return { ok: false, reason: 'Submission failed bot protection verification.' };
  }
  return { ok: true };
}

Deno.serve(async (req: Request) => {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  const allowedOrigins = getAllowedOrigins(Deno.env.get('ALLOWED_ORIGINS'));
  const origin = req.headers.get('Origin');
  const corsHeaders = buildCorsHeaders(origin, allowedOrigins, correlationId);

  if (req.method === 'OPTIONS') {
    if (!isOriginAllowed(origin, allowedOrigins)) {
      return jsonError('ORIGIN_NOT_ALLOWED', 'Origin not allowed.', correlationId, 403, undefined, corsHeaders);
    }
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (!isOriginAllowed(origin, allowedOrigins)) {
    return jsonError('ORIGIN_NOT_ALLOWED', 'Origin not allowed.', correlationId, 403, undefined, corsHeaders);
  }

  if (req.method !== 'POST') {
    return jsonError('METHOD_NOT_ALLOWED', 'POST method is required.', correlationId, 405, undefined, corsHeaders);
  }

  const contentType = req.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return jsonError('UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.', correlationId, 415, undefined, corsHeaders);
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_PAYLOAD_BYTES) {
    return jsonError('PAYLOAD_TOO_LARGE', 'Request payload exceeds 32 KB limit.', correlationId, 413, undefined, corsHeaders);
  }

  let parsedBody: EnquiryInput;
  try {
    parsedBody = JSON.parse(rawBody) as EnquiryInput;
  } catch {
    return jsonError('INVALID_JSON', 'Malformed JSON request body.', correlationId, 400, undefined, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !secretKey) {
    console.error(`[public-enquiry] Missing server credentials (${correlationId})`);
    return jsonError('SERVER_CONFIG_ERROR', 'Service temporarily unavailable.', correlationId, 500, undefined, corsHeaders);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || '';
  const ipHash = clientIp ? await sha256Hex(clientIp) : null;
  const rateLimitPerHour = Math.max(1, Number(Deno.env.get('PUBLIC_ENQUIRY_RATE_LIMIT_PER_HOUR') || '10'));

  const repo: EnquiryRepo = {
    async getOrganizationSettings() {
      const { data: org } = await admin.from('organizations').select('id').eq('slug', 'prakut').single();
      const orgId = org?.id ?? '00000000-0000-0000-0000-000000000001';
      const { data: settings } = await admin
        .from('organization_settings')
        .select('duplicate_window_hours, require_consent_checkbox, consent_text_version')
        .eq('organization_id', orgId)
        .maybeSingle();

      return {
        organizationId: orgId,
        duplicateWindowHours: settings?.duplicate_window_hours ?? 72,
        requireConsentCheckbox: settings?.require_consent_checkbox ?? false,
        consentTextVersion: settings?.consent_text_version ?? null,
      };
    },
    async findSubmissionByIdempotencyKey(idempotencyKey) {
      const { data } = await admin
        .from('form_submissions')
        .select('submission_reference, processing_status, lead_id, newsletter_subscription_id')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      return data ?? null;
    },
    async countRecentSubmissionsByIp(hash, sinceIso) {
      const { count } = await admin
        .from('form_submissions')
        .select('id', { count: 'exact', head: true })
        .eq('ip_hash', hash)
        .gte('received_at', sinceIso);
      return count ?? 0;
    },
    async countRecentSubmissionsByEmail(email, sinceIso) {
      const { count } = await admin
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .ilike('email_snapshot', email)
        .gte('created_at', sinceIso);
      return count ?? 0;
    },
    async findMatchingContact(orgId, email, normalizedPhone) {
      if (email) {
        const { data } = await admin
          .from('contacts')
          .select('id')
          .eq('organization_id', orgId)
          .ilike('email', email)
          .limit(1)
          .maybeSingle();
        if (data?.id) return data.id;
      }
      if (normalizedPhone) {
        const { data } = await admin
          .from('contacts')
          .select('id')
          .eq('organization_id', orgId)
          .eq('normalized_phone', normalizedPhone)
          .limit(1)
          .maybeSingle();
        if (data?.id) return data.id;
      }
      return null;
    },
    async createContact(payload) {
      const { data, error } = await admin.from('contacts').insert(payload).select('id').single();
      if (error) throw error;
      return data.id;
    },
    async createFarm(payload) {
      const { data, error } = await admin.from('farms').insert(payload).select('id').single();
      if (error) throw error;
      return data.id;
    },
    async linkFarmContact(orgId, farmId, contactId) {
      await admin.from('farm_contacts').upsert(
        { organization_id: orgId, farm_id: farmId, contact_id: contactId, relationship_type: 'owner', is_primary: true },
        { onConflict: 'farm_id,contact_id' },
      );
    },
    async findDuplicateLead(orgId, email, normalizedPhone, sinceIso) {
      if (email) {
        const { data } = await admin
          .from('leads')
          .select('id')
          .eq('organization_id', orgId)
          .ilike('email_snapshot', email)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (data?.id) return data.id;
      }
      if (normalizedPhone) {
        const { data } = await admin
          .from('leads')
          .select('id')
          .eq('organization_id', orgId)
          .eq('normalized_phone_snapshot', normalizedPhone)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (data?.id) return data.id;
      }
      return null;
    },
    async createLead(payload) {
      const { data, error } = await admin.from('leads').insert(payload).select('id, lead_number').single();
      if (error) throw error;
      return data;
    },
    async createAuditRequest(payload) {
      const { data, error } = await admin.from('audit_requests').insert(payload).select('id, audit_number').single();
      if (error) throw error;
      return data;
    },
    async createInitialFollowUpTask(payload) {
      await admin.from('activities').insert({ ...payload, type: 'task', task_status: 'open' });
    },
    async upsertNewsletterSubscription(payload) {
      const { data: existing } = await admin
        .from('newsletter_subscriptions')
        .select('id, subscription_reference, status')
        .eq('organization_id', payload.organization_id)
        .eq('email', payload.email)
        .maybeSingle();

      if (existing && existing.status === 'subscribed') {
        return { id: existing.id, subscription_reference: existing.subscription_reference, already_subscribed: true };
      }

      const { data, error } = await admin
        .from('newsletter_subscriptions')
        .upsert(
          {
            organization_id: payload.organization_id,
            email: payload.email,
            source_page: payload.source_page,
            campaign: payload.campaign,
            status: 'subscribed',
            consent_status: payload.consent_status,
            consent_text_version: payload.consent_text_version,
            consented_at: payload.consented_at,
            unsubscribed_at: null,
          },
          { onConflict: 'organization_id,email' },
        )
        .select('id, subscription_reference')
        .single();
      if (error) throw error;
      return { id: data.id, subscription_reference: data.subscription_reference, already_subscribed: false };
    },
    async createFormSubmission(payload) {
      const { data, error } = await admin.from('form_submissions').insert(payload).select('submission_reference').single();
      if (error) throw error;
      return data;
    },
    async queueNotification(payload) {
      const recipient = Deno.env.get('CRM_NOTIFICATION_RECIPIENTS') || 'unconfigured';
      const provider = Deno.env.get('NOTIFICATION_PROVIDER') || 'disabled';
      await admin.from('notification_outbox').insert({
        ...payload,
        recipient,
        channel: 'email',
        status: provider === 'disabled' ? 'skipped_unconfigured' : 'pending',
      });
    },
    async writeAuditLog(payload) {
      await admin.from('audit_logs').insert(payload);
    },
  };

  try {
    const result = await processPublicEnquiry(parsedBody, repo, {
      ipHash,
      correlationId,
      rateLimitPerHour,
      verifyRecaptcha: verifyRecaptchaEnterprise,
      dispatchNotifications: async () => {
        const provider = Deno.env.get('NOTIFICATION_PROVIDER') || 'disabled';
        if (provider === 'disabled') return;
        await fetch(`${supabaseUrl}/functions/v1/send-notification`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${secretKey}`,
            'x-correlation-id': correlationId,
          },
          body: JSON.stringify({ trigger: 'public-enquiry' }),
        });
      },
    });

    if (result.error) {
      return jsonError(result.error.code, result.error.message, correlationId, result.status, result.error.fields, corsHeaders);
    }
    return jsonSuccess(result.body, correlationId, result.status, corsHeaders);
  } catch (err) {
    console.error(`[public-enquiry] Unhandled failure (${correlationId}):`, err instanceof Error ? err.message : 'unknown');
    return jsonError('INTERNAL_ERROR', 'We could not save your enquiry right now. Please try again or call +91 98843 06922.', correlationId, 500, undefined, corsHeaders);
  }
});
