// Supabase Edge Function: /functions/v1/admin-api/v1/*
// Authenticated internal CRM + CMS + Admin router implementing 06_API_Specification.md.

import { buildLeadsCsv, canSeeFullPhone, hasPermission } from '../_shared/admin-core.ts';
import type { StaffRole } from '../_shared/admin-core.ts';
import { getServiceClient, requireStaffSession } from '../_shared/auth.ts';
import type { StaffContext } from '../_shared/auth.ts';
import { buildCorsHeaders, getAllowedOrigins, isOriginAllowed } from '../_shared/cors.ts';
import { jsonError, jsonSuccess } from '../_shared/response.ts';
import {
  isValidUuid,
  maskPhone,
  normalizeEmail,
  normalizePhone,
  parseFarmSize,
  sanitizePlainText,
  validateCmsSectionContent,
  validateSafeUrl,
} from '../_shared/validation.ts';
import type { CmsSectionType } from '../_shared/validation.ts';

function parsePagination(url: URL): { limit: number; offset: number } {
  const limitRaw = Number(url.searchParams.get('limit') || '25');
  const offsetRaw = Number(url.searchParams.get('offset') || '0');
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.floor(limitRaw)), 100) : 25;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;
  return { limit, offset };
}

function getSubPath(reqUrl: string): string {
  const url = new URL(reqUrl);
  const idx = url.pathname.indexOf('/admin-api');
  const tail = idx >= 0 ? url.pathname.slice(idx + '/admin-api'.length) : url.pathname;
  return tail.replace(/^\/v1/, '') || '/';
}

function requirePerm(
  staff: StaffContext,
  perm: Parameters<typeof hasPermission>[1],
  correlationId: string,
  corsHeaders: Record<string, string>,
): Response | null {
  if (!hasPermission(staff.roles as StaffRole[], perm)) {
    return jsonError('FORBIDDEN', 'You do not have permission to perform this action.', correlationId, 403, undefined, corsHeaders);
  }
  return null;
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

  let admin;
  try {
    admin = getServiceClient();
  } catch {
    return jsonError('SERVER_CONFIG_ERROR', 'Service unavailable.', correlationId, 500, undefined, corsHeaders);
  }

  const authResult = await requireStaffSession(req, admin);
  if (authResult.error || !authResult.staff) {
    return jsonError(
      authResult.error?.code || 'UNAUTHORIZED',
      authResult.error?.message || 'Authentication required.',
      correlationId,
      authResult.error?.status || 401,
      undefined,
      corsHeaders,
    );
  }

  const staff = authResult.staff;
  const orgId = staff.organizationId;
  const url = new URL(req.url);
  const path = getSubPath(req.url);
  const method = req.method.toUpperCase();

  try {
    // 1. DASHBOARD
    if (method === 'GET' && path === '/dashboard') {
      const denied = requirePerm(staff, 'crm.dashboard.read', correlationId, corsHeaders);
      if (denied) return denied;

      const fromDate = url.searchParams.get('from');
      const toDate = url.searchParams.get('to');
      const ownerFilter = url.searchParams.get('owner_id');
      const serviceFilter = url.searchParams.get('service');
      const sourceFilter = url.searchParams.get('source');
      const statusFilter = url.searchParams.get('status');

      let leadsQ = admin.from('leads').select('id, status, source, service_interest, assigned_to, created_at').eq('organization_id', orgId).is('archived_at', null);
      if (staff.roles.includes('sales_business_development') && !staff.roles.some((r) => ['super_admin', 'crm_manager', 'read_only_management'].includes(r)) && staff.salesScope === 'assigned') {
        leadsQ = leadsQ.eq('assigned_to', staff.userId);
      }
      if (fromDate) leadsQ = leadsQ.gte('created_at', fromDate);
      if (toDate) leadsQ = leadsQ.lte('created_at', toDate);
      if (ownerFilter && isValidUuid(ownerFilter)) leadsQ = leadsQ.eq('assigned_to', ownerFilter);
      if (serviceFilter) leadsQ = leadsQ.eq('service_interest', serviceFilter);
      if (sourceFilter) leadsQ = leadsQ.eq('source', sourceFilter);
      if (statusFilter) leadsQ = leadsQ.eq('status', statusFilter);

      const { data: leads = [] } = await leadsQ;

      const now = new Date();
      const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const startOfWeek = new Date(startOfDay);
      startOfWeek.setUTCDate(startOfWeek.getUTCDate() - startOfWeek.getUTCDay());
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

      const byStatus: Record<string, number> = {};
      const bySource: Record<string, number> = {};
      const byService: Record<string, number> = {};
      let todayCount = 0;
      let weekCount = 0;
      let monthCount = 0;

      for (const l of leads || []) {
        const dt = new Date(l.created_at);
        if (dt >= startOfDay) todayCount++;
        if (dt >= startOfWeek) weekCount++;
        if (dt >= startOfMonth) monthCount++;
        byStatus[l.status] = (byStatus[l.status] || 0) + 1;
        bySource[l.source] = (bySource[l.source] || 0) + 1;
        const svc = l.service_interest || 'Unspecified';
        byService[svc] = (byService[svc] || 0) + 1;
      }

      const { data: tasks = [] } = await admin
        .from('activities')
        .select('id, due_at, task_status, assigned_to')
        .eq('organization_id', orgId)
        .eq('task_status', 'open')
        .not('due_at', 'is', null);

      const endOfToday = new Date(startOfDay);
      endOfToday.setUTCDate(endOfToday.getUTCDate() + 1);
      let dueToday = 0;
      let overdue = 0;
      for (const t of tasks || []) {
        const due = new Date(t.due_at);
        if (due < now) overdue++;
        if (due >= startOfDay && due < endOfToday) dueToday++;
      }

      const { data: upcomingAudits = [] } = await admin
        .from('audit_requests')
        .select('id, audit_number, service_type, appointment_at, status')
        .eq('organization_id', orgId)
        .in('status', ['requested', 'contact_pending', 'scheduled', 'in_progress'])
        .order('appointment_at', { ascending: true, nullsFirst: false })
        .limit(10);

      const { data: opps = [] } = await admin
        .from('opportunities')
        .select('id, stage, estimated_value, loss_reason')
        .eq('organization_id', orgId)
        .is('archived_at', null);

      const oppByStage: Record<string, { count: number; value: number }> = {};
      let openOppsValue = 0;
      let wonCount = 0;
      let lostCount = 0;
      const lossReasons: Record<string, number> = {};

      for (const o of opps || []) {
        const val = Number(o.estimated_value || 0);
        if (!oppByStage[o.stage]) oppByStage[o.stage] = { count: 0, value: 0 };
        oppByStage[o.stage].count += 1;
        oppByStage[o.stage].value += val;
        if (o.stage === 'won') wonCount++;
        else if (o.stage === 'lost') {
          lostCount++;
          const r = o.loss_reason || 'Unspecified';
          lossReasons[r] = (lossReasons[r] || 0) + 1;
        } else {
          openOppsValue += val;
        }
      }

      return jsonSuccess(
        {
          kpis: {
            leads_today: todayCount,
            leads_this_week: weekCount,
            leads_this_month: monthCount,
            leads_total: (leads || []).length,
            follow_ups_due_today: dueToday,
            follow_ups_overdue: overdue,
            open_opportunities_value: openOppsValue,
            won_count: wonCount,
            lost_count: lostCount,
          },
          breakdowns: {
            leads_by_status: byStatus,
            leads_by_source: bySource,
            leads_by_service: byService,
            opportunities_by_stage: oppByStage,
            loss_reasons: lossReasons,
          },
          upcoming_audits: upcomingAudits,
        },
        correlationId,
        200,
        corsHeaders,
      );
    }

    // 2. LEADS: Assign, Merge, Export, Activities
    const assignMatch = path.match(/^\/leads\/([^/]+)\/assign$/);
    if (method === 'POST' && assignMatch) {
      const denied = requirePerm(staff, 'crm.leads.assign', correlationId, corsHeaders);
      if (denied) return denied;
      const leadId = assignMatch[1];
      if (!isValidUuid(leadId)) return jsonError('INVALID_ID', 'Invalid lead ID.', correlationId, 400, undefined, corsHeaders);

      const body = await req.json();
      const newOwnerId = body.assigned_to ? String(body.assigned_to) : null;
      const reason = sanitizePlainText(body.reason, 300) || null;
      if (newOwnerId && !isValidUuid(newOwnerId)) {
        return jsonError('VALIDATION_ERROR', 'Invalid assignee ID.', correlationId, 422, { assigned_to: 'Must be a valid user UUID.' }, corsHeaders);
      }

      const { data: lead } = await admin.from('leads').select('id, organization_id, assigned_to, lead_number, service_interest').eq('id', leadId).eq('organization_id', orgId).maybeSingle();
      if (!lead) return jsonError('NOT_FOUND', 'Lead not found.', correlationId, 404, undefined, corsHeaders);

      await admin.from('leads').update({ assigned_to: newOwnerId }).eq('id', leadId);
      await admin.from('assignment_history').insert({
        organization_id: orgId,
        entity_type: 'lead',
        entity_id: leadId,
        old_user_id: lead.assigned_to,
        new_user_id: newOwnerId,
        changed_by: staff.userId,
        reason,
      });
      await admin.from('audit_logs').insert({
        organization_id: orgId,
        actor_id: staff.userId,
        action: 'ASSIGN_LEAD',
        entity_type: 'lead',
        entity_id: leadId,
        before_data_redacted: { assigned_to: lead.assigned_to },
        after_data_redacted: { assigned_to: newOwnerId, reason },
        correlation_id: correlationId,
      });

      if (newOwnerId) {
        const { data: assignee } = await admin.from('profiles').select('email').eq('id', newOwnerId).maybeSingle();
        if (assignee?.email) {
          await admin.from('notification_outbox').insert({
            organization_id: orgId,
            event_type: 'LEAD_ASSIGNED',
            entity_type: 'lead',
            entity_id: leadId,
            recipient: assignee.email,
            channel: 'email',
            payload_redacted: { lead_number: lead.lead_number, service_interest: lead.service_interest },
            status: (Deno.env.get('NOTIFICATION_PROVIDER') || 'disabled') === 'disabled' ? 'skipped_unconfigured' : 'pending',
            correlation_id: correlationId,
          });
        }
      }

      return jsonSuccess({ lead_id: leadId, assigned_to: newOwnerId }, correlationId, 200, corsHeaders);
    }

    const mergeMatch = path.match(/^\/leads\/([^/]+)\/merge$/);
    if (method === 'POST' && mergeMatch) {
      const denied = requirePerm(staff, 'crm.leads.merge', correlationId, corsHeaders);
      if (denied) return denied;
      const duplicateId = mergeMatch[1];
      const body = await req.json();
      const primaryId = String(body.primary_lead_id || '');
      if (!isValidUuid(duplicateId) || !isValidUuid(primaryId) || duplicateId === primaryId) {
        return jsonError('VALIDATION_ERROR', 'Valid distinct primary_lead_id is required.', correlationId, 422, undefined, corsHeaders);
      }

      await admin.from('activities').update({ lead_id: primaryId }).eq('lead_id', duplicateId).eq('organization_id', orgId);
      await admin.from('audit_requests').update({ lead_id: primaryId }).eq('lead_id', duplicateId).eq('organization_id', orgId);
      await admin.from('opportunities').update({ lead_id: primaryId }).eq('lead_id', duplicateId).eq('organization_id', orgId);
      await admin.from('leads').update({ duplicate_of: primaryId, status: 'disqualified', closed_reason: `Merged into primary lead ${primaryId}` }).eq('id', duplicateId).eq('organization_id', orgId);

      await admin.from('audit_logs').insert({
        organization_id: orgId,
        actor_id: staff.userId,
        action: 'MERGE_DUPLICATE_LEAD',
        entity_type: 'lead',
        entity_id: duplicateId,
        after_data_redacted: { duplicate_lead_id: duplicateId, primary_lead_id: primaryId },
        correlation_id: correlationId,
      });

      return jsonSuccess({ merged_into: primaryId, duplicate_lead_id: duplicateId }, correlationId, 200, corsHeaders);
    }

    if (method === 'POST' && path === '/exports/leads') {
      const denied = requirePerm(staff, 'crm.leads.export', correlationId, corsHeaders);
      if (denied) return denied;

      const body = await req.json().catch(() => ({}));
      const status = typeof body.status === 'string' && body.status !== 'All' ? body.status : null;
      const source = typeof body.source === 'string' && body.source !== 'All' ? body.source : null;

      let q = admin
        .from('leads')
        .select('lead_number, full_name_snapshot, phone_snapshot, email_snapshot, source, source_page, service_interest, farm_location_snapshot, farm_size_snapshot, current_crop_snapshot, status, priority, created_at')
        .eq('organization_id', orgId)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(2000);

      if (status) q = q.eq('status', status);
      if (source) q = q.eq('source', source);

      const { data: rows = [], error } = await q;
      if (error) throw error;

      const csv = buildLeadsCsv(rows || [], staff.roles as StaffRole[]);

      await admin.from('audit_logs').insert({
        organization_id: orgId,
        actor_id: staff.userId,
        action: 'EXPORT_LEADS_CSV',
        entity_type: 'lead',
        after_data_redacted: { row_count: (rows || []).length, filters: { status, source }, masked_phones: !canSeeFullPhone(staff.roles as StaffRole[]) },
        correlation_id: correlationId,
      });

      return new Response(csv, {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="prakut_leads_${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    // 3. OPPORTUNITIES: Idempotent Won Conversion
    const convertMatch = path.match(/^\/opportunities\/([^/]+)\/convert$/);
    if (method === 'POST' && convertMatch) {
      const denied = requirePerm(staff, 'crm.opportunities.convert', correlationId, corsHeaders);
      if (denied) return denied;
      const oppId = convertMatch[1];
      if (!isValidUuid(oppId)) return jsonError('INVALID_ID', 'Invalid opportunity ID.', correlationId, 400, undefined, corsHeaders);

      const body = await req.json().catch(() => ({}));
      const { data: existingProj } = await admin.from('projects').select('*').eq('opportunity_id', oppId).eq('organization_id', orgId).maybeSingle();
      if (existingProj) {
        return jsonSuccess({ already_converted: true, project: existingProj }, correlationId, 200, corsHeaders);
      }

      const { data: opp } = await admin.from('opportunities').select('*').eq('id', oppId).eq('organization_id', orgId).maybeSingle();
      if (!opp) return jsonError('NOT_FOUND', 'Opportunity not found.', correlationId, 404, undefined, corsHeaders);
      if (opp.stage === 'lost') return jsonError('CONFLICT', 'Cannot convert a lost opportunity.', correlationId, 409, undefined, corsHeaders);

      if (opp.stage !== 'won') {
        await admin.from('opportunities').update({ stage: 'won', won_at: new Date().toISOString(), probability: 100 }).eq('id', oppId);
      }

      const { data: project, error: projErr } = await admin
        .from('projects')
        .insert({
          organization_id: orgId,
          name: sanitizePlainText(body.name, 160) || opp.name,
          opportunity_id: opp.id,
          contact_id: opp.contact_id,
          farm_id: opp.farm_id,
          service_scope: sanitizePlainText(body.service_scope, 500) || opp.service_type,
          status: 'onboarding',
          start_date: body.start_date || new Date().toISOString().slice(0, 10),
          owner_id: opp.owner_id || staff.userId,
          created_by: staff.userId,
        })
        .select('*')
        .single();

      if (projErr) {
        // Handle race condition via unique opportunity_id constraint idempotently
        const { data: raceProj } = await admin.from('projects').select('*').eq('opportunity_id', oppId).maybeSingle();
        if (raceProj) return jsonSuccess({ already_converted: true, project: raceProj }, correlationId, 200, corsHeaders);
        throw projErr;
      }

      if (opp.lead_id) {
        await admin.from('leads').update({ status: 'converted' }).eq('id', opp.lead_id).eq('status', 'qualified');
      }

      await admin.from('audit_logs').insert({
        organization_id: orgId,
        actor_id: staff.userId,
        action: 'CONVERT_OPPORTUNITY_WON',
        entity_type: 'project',
        entity_id: project.id,
        after_data_redacted: { opportunity_id: opp.id, project_number: project.project_number },
        correlation_id: correlationId,
      });

      return jsonSuccess({ already_converted: false, project }, correlationId, 201, corsHeaders);
    }

    // 4. PRIVATE STORAGE SIGNED URLS (Audit Reports & Quotations)
    const auditUrlMatch = path.match(/^\/audit-requests\/([^/]+)\/report-url$/);
    if (method === 'POST' && auditUrlMatch) {
      const denied = requirePerm(staff, 'crm.audits.read', correlationId, corsHeaders);
      if (denied) return denied;
      const auditId = auditUrlMatch[1];
      if (!isValidUuid(auditId)) return jsonError('INVALID_ID', 'Invalid audit ID.', correlationId, 400, undefined, corsHeaders);

      const { data: audit } = await admin.from('audit_requests').select('id, assigned_auditor, private_report_path').eq('id', auditId).eq('organization_id', orgId).maybeSingle();
      if (!audit || !audit.private_report_path) {
        return jsonError('NOT_FOUND', 'Private audit report not found.', correlationId, 404, undefined, corsHeaders);
      }
      if (staff.roles.includes('farm_audit_ops_coordinator') && !staff.roles.some((r) => ['super_admin', 'crm_manager', 'read_only_management'].includes(r)) && audit.assigned_auditor !== staff.userId) {
        return jsonError('FORBIDDEN', 'You can only access reports for your assigned audits.', correlationId, 403, undefined, corsHeaders);
      }

      const { data: signed, error: signErr } = await admin.storage.from('crm-private-docs').createSignedUrl(audit.private_report_path, 120);
      if (signErr || !signed) return jsonError('STORAGE_ERROR', 'Unable to generate signed download URL.', correlationId, 500, undefined, corsHeaders);

      return jsonSuccess({ signed_url: signed.signedUrl, expires_in_seconds: 120 }, correlationId, 200, corsHeaders);
    }

    const quoteUrlMatch = path.match(/^\/quotations\/([^/]+)\/file-url$/);
    if (method === 'POST' && quoteUrlMatch) {
      const denied = requirePerm(staff, 'crm.quotations.read', correlationId, corsHeaders);
      if (denied) return denied;
      const quoteId = quoteUrlMatch[1];
      if (!isValidUuid(quoteId)) return jsonError('INVALID_ID', 'Invalid quotation ID.', correlationId, 400, undefined, corsHeaders);

      const { data: quote } = await admin.from('quotations').select('id, private_file_path').eq('id', quoteId).eq('organization_id', orgId).maybeSingle();
      if (!quote || !quote.private_file_path) return jsonError('NOT_FOUND', 'Quotation document not found.', correlationId, 404, undefined, corsHeaders);

      const { data: signed, error: signErr } = await admin.storage.from('crm-private-docs').createSignedUrl(quote.private_file_path, 120);
      if (signErr || !signed) return jsonError('STORAGE_ERROR', 'Unable to generate signed download URL.', correlationId, 500, undefined, corsHeaders);

      return jsonSuccess({ signed_url: signed.signedUrl, expires_in_seconds: 120 }, correlationId, 200, corsHeaders);
    }

    // 5. CMS WORKFLOWS: Validate Sections, Preview, Submit Review, Publish, Unpublish, Restore
    if (method === 'GET' && path.startsWith('/cms/preview/')) {
      const denied = requirePerm(staff, 'cms.read', correlationId, corsHeaders);
      if (denied) return denied;
      const pageId = path.replace('/cms/preview/', '');
      if (!isValidUuid(pageId)) return jsonError('INVALID_ID', 'Invalid page ID.', correlationId, 400, undefined, corsHeaders);

      const { data: page } = await admin.from('cms_pages').select('*').eq('id', pageId).eq('organization_id', orgId).maybeSingle();
      if (!page) return jsonError('NOT_FOUND', 'Page not found.', correlationId, 404, undefined, corsHeaders);
      const { data: sections = [] } = await admin.from('cms_page_sections').select('*').eq('page_id', pageId).order('sort_order', { ascending: true });

      return jsonSuccess({ page, sections, preview_only: true }, correlationId, 200, {
        ...corsHeaders,
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store',
      });
    }

    const pageUpdateMatch = path.match(/^\/cms\/pages\/([^/]+)$/);
    if (method === 'PATCH' && pageUpdateMatch) {
      const denied = requirePerm(staff, 'cms.edit', correlationId, corsHeaders);
      if (denied) return denied;
      const pageId = pageUpdateMatch[1];
      if (!isValidUuid(pageId)) return jsonError('INVALID_ID', 'Invalid page ID.', correlationId, 400, undefined, corsHeaders);

      const body = await req.json();
      const { data: existingPage } = await admin.from('cms_pages').select('*').eq('id', pageId).eq('organization_id', orgId).maybeSingle();
      if (!existingPage) return jsonError('NOT_FOUND', 'Page not found.', correlationId, 404, undefined, corsHeaders);

      if (body.canonical_url && !validateSafeUrl(body.canonical_url)) {
        return jsonError('VALIDATION_ERROR', 'Canonical URL is invalid.', correlationId, 422, { canonical_url: 'Invalid URL.' }, corsHeaders);
      }

      if (Array.isArray(body.sections)) {
        for (const sec of body.sections) {
          const check = validateCmsSectionContent(sec.section_type as CmsSectionType, sec.content_json);
          if (!check.valid) {
            return jsonError('VALIDATION_ERROR', check.error || 'Invalid section content.', correlationId, 422, undefined, corsHeaders);
          }
        }
        for (const sec of body.sections) {
          await admin.from('cms_page_sections').upsert(
            {
              organization_id: orgId,
              page_id: pageId,
              section_key: sanitizePlainText(sec.section_key, 80),
              section_type: sec.section_type,
              sort_order: Number(sec.sort_order || 0),
              content_json: sec.content_json,
              status: 'draft',
              updated_by: staff.userId,
            },
            { onConflict: 'page_id,section_key' },
          );
        }
      }

      const patchFields: Record<string, unknown> = {
        status: 'draft',
        updated_by: staff.userId,
      };
      if (typeof body.title === 'string' && body.title.trim()) patchFields.title = sanitizePlainText(body.title, 180);
      if (body.seo_title !== undefined) patchFields.seo_title = sanitizePlainText(body.seo_title, 180) || null;
      if (body.meta_description !== undefined) patchFields.meta_description = sanitizePlainText(body.meta_description, 320) || null;
      if (body.canonical_url !== undefined) patchFields.canonical_url = sanitizePlainText(body.canonical_url, 300) || null;
      if (body.og_title !== undefined) patchFields.og_title = sanitizePlainText(body.og_title, 180) || null;
      if (body.og_description !== undefined) patchFields.og_description = sanitizePlainText(body.og_description, 320) || null;

      // Slug change requires publisher/super_admin + creates safe redirect
      if (typeof body.slug === 'string' && body.slug.trim() && body.slug.trim() !== existingPage.slug) {
        if (!hasPermission(staff.roles as StaffRole[], 'cms.slug_redirect')) {
          return jsonError('FORBIDDEN', 'Only Publisher or Super Admin can change page slugs.', correlationId, 403, undefined, corsHeaders);
        }
        const newSlug = body.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
        const oldRoute = existingPage.route_path;
        const newRoute = `/${newSlug}.html`;
        patchFields.slug = newSlug;
        patchFields.route_path = newRoute;
        if (oldRoute !== newRoute) {
          await admin.from('cms_redirects').upsert({
            organization_id: orgId,
            from_path: oldRoute,
            to_path: newRoute,
            status_code: 301,
            active: true,
            created_by: staff.userId,
          }, { onConflict: 'from_path' });
        }
      }

      const { data: updatedPage } = await admin.from('cms_pages').update(patchFields).eq('id', pageId).select('*').single();
      const { data: sections = [] } = await admin.from('cms_page_sections').select('*').eq('page_id', pageId).order('sort_order', { ascending: true });
      const { data: maxRev } = await admin.from('cms_revisions').select('revision_number').eq('content_type', 'page').eq('content_id', pageId).order('revision_number', { ascending: false }).limit(1).maybeSingle();
      const nextRev = (maxRev?.revision_number || 0) + 1;

      await admin.from('cms_revisions').insert({
        organization_id: orgId,
        content_type: 'page',
        content_id: pageId,
        revision_number: nextRev,
        snapshot_json: { ...updatedPage, sections },
        change_note: sanitizePlainText(body.change_note, 300) || 'Saved draft',
        is_published_snapshot: false,
        created_by: staff.userId,
      });

      return jsonSuccess({ page: updatedPage, sections, revision_number: nextRev }, correlationId, 200, corsHeaders);
    }

    const reviewMatch = path.match(/^\/cms\/pages\/([^/]+)\/submit-review$/);
    if (method === 'POST' && reviewMatch) {
      const denied = requirePerm(staff, 'cms.edit', correlationId, corsHeaders);
      if (denied) return denied;
      const pageId = reviewMatch[1];
      if (!isValidUuid(pageId)) return jsonError('INVALID_ID', 'Invalid page ID.', correlationId, 400, undefined, corsHeaders);

      await admin.from('cms_pages').update({ status: 'in_review', updated_by: staff.userId }).eq('id', pageId).eq('organization_id', orgId);
      await admin.from('cms_publishing_events').insert({
        organization_id: orgId,
        content_type: 'page',
        content_id: pageId,
        action: 'submit_review',
        actor_id: staff.userId,
      });
      return jsonSuccess({ page_id: pageId, status: 'in_review' }, correlationId, 200, corsHeaders);
    }

    const publishMatch = path.match(/^\/cms\/pages\/([^/]+)\/publish$/);
    if (method === 'POST' && publishMatch) {
      const denied = requirePerm(staff, 'cms.publish', correlationId, corsHeaders);
      if (denied) return denied;
      const pageId = publishMatch[1];
      if (!isValidUuid(pageId)) return jsonError('INVALID_ID', 'Invalid page ID.', correlationId, 400, undefined, corsHeaders);

      const body = await req.json().catch(() => ({}));
      const { data: page } = await admin.from('cms_pages').select('*').eq('id', pageId).eq('organization_id', orgId).maybeSingle();
      if (!page) return jsonError('NOT_FOUND', 'Page not found.', correlationId, 404, undefined, corsHeaders);

      const { data: sections = [] } = await admin.from('cms_page_sections').select('*').eq('page_id', pageId).neq('status', 'archived').order('sort_order', { ascending: true });
      const { data: maxRev } = await admin.from('cms_revisions').select('revision_number').eq('content_type', 'page').eq('content_id', pageId).order('revision_number', { ascending: false }).limit(1).maybeSingle();
      const nextRev = (maxRev?.revision_number || 0) + 1;

      const snapshot = {
        slug: page.slug,
        route_path: page.route_path,
        title: page.title,
        seo_title: page.seo_title,
        meta_description: page.meta_description,
        canonical_url: page.canonical_url,
        og_title: page.og_title,
        og_description: page.og_description,
        og_image_id: page.og_image_id,
        sections: (sections || []).map((s: Record<string, unknown>) => ({
          section_key: s.section_key,
          section_type: s.section_type,
          sort_order: s.sort_order,
          content_json: s.content_json,
        })),
      };

      const { data: rev, error: revErr } = await admin.from('cms_revisions').insert({
        organization_id: orgId,
        content_type: 'page',
        content_id: pageId,
        revision_number: nextRev,
        snapshot_json: snapshot,
        change_note: sanitizePlainText(body.change_note, 300) || 'Published revision',
        is_published_snapshot: true,
        created_by: staff.userId,
      }).select('*').single();
      if (revErr) throw revErr;

      await admin.from('cms_page_sections').update({ status: 'published', updated_by: staff.userId }).eq('page_id', pageId).neq('status', 'archived');
      await admin.from('cms_pages').update({ status: 'published', published_revision_id: rev.id, published_at: new Date().toISOString(), updated_by: staff.userId }).eq('id', pageId);
      await admin.from('cms_publishing_events').insert({ organization_id: orgId, content_type: 'page', content_id: pageId, revision_id: rev.id, action: 'publish', reason: sanitizePlainText(body.change_note, 300) || null, actor_id: staff.userId });
      await admin.from('audit_logs').insert({ organization_id: orgId, actor_id: staff.userId, action: 'CMS_PUBLISH_PAGE', entity_type: 'cms_page', entity_id: pageId, after_data_redacted: { slug: page.slug, revision_number: nextRev }, correlation_id: correlationId });

      return jsonSuccess({ page_id: pageId, revision_id: rev.id, revision_number: nextRev, status: 'published' }, correlationId, 200, corsHeaders);
    }

    const unpublishMatch = path.match(/^\/cms\/pages\/([^/]+)\/unpublish$/);
    if (method === 'POST' && unpublishMatch) {
      const denied = requirePerm(staff, 'cms.publish', correlationId, corsHeaders);
      if (denied) return denied;
      const pageId = unpublishMatch[1];
      const body = await req.json().catch(() => ({}));
      const reason = sanitizePlainText(body.reason, 300) || null;

      await admin.from('cms_pages').update({ status: 'archived', published_revision_id: null, updated_by: staff.userId }).eq('id', pageId).eq('organization_id', orgId);
      await admin.from('cms_publishing_events').insert({ organization_id: orgId, content_type: 'page', content_id: pageId, action: 'unpublish', reason, actor_id: staff.userId });
      await admin.from('audit_logs').insert({ organization_id: orgId, actor_id: staff.userId, action: 'CMS_UNPUBLISH_PAGE', entity_type: 'cms_page', entity_id: pageId, after_data_redacted: { reason }, correlation_id: correlationId });
      return jsonSuccess({ page_id: pageId, status: 'archived' }, correlationId, 200, corsHeaders);
    }

    const restoreMatch = path.match(/^\/cms\/pages\/([^/]+)\/restore\/([^/]+)$/);
    if (method === 'POST' && restoreMatch) {
      const denied = requirePerm(staff, 'cms.edit', correlationId, corsHeaders);
      if (denied) return denied;
      const [, pageId, revId] = restoreMatch;
      if (!isValidUuid(pageId) || !isValidUuid(revId)) return jsonError('INVALID_ID', 'Invalid ID.', correlationId, 400, undefined, corsHeaders);

      const { data: rev } = await admin.from('cms_revisions').select('*').eq('id', revId).eq('content_id', pageId).eq('organization_id', orgId).maybeSingle();
      if (!rev) return jsonError('NOT_FOUND', 'Revision not found.', correlationId, 404, undefined, corsHeaders);

      const snap = (rev.snapshot_json || {}) as Record<string, unknown>;
      await admin.from('cms_pages').update({
        title: typeof snap.title === 'string' ? snap.title : undefined,
        seo_title: (snap.seo_title as string | null) ?? null,
        meta_description: (snap.meta_description as string | null) ?? null,
        canonical_url: (snap.canonical_url as string | null) ?? null,
        og_title: (snap.og_title as string | null) ?? null,
        og_description: (snap.og_description as string | null) ?? null,
        status: 'draft',
        updated_by: staff.userId,
      }).eq('id', pageId);

      if (Array.isArray(snap.sections)) {
        for (const sec of snap.sections as Array<Record<string, unknown>>) {
          await admin.from('cms_page_sections').upsert({
            organization_id: orgId,
            page_id: pageId,
            section_key: String(sec.section_key),
            section_type: String(sec.section_type),
            sort_order: Number(sec.sort_order || 0),
            content_json: sec.content_json || {},
            status: 'draft',
            updated_by: staff.userId,
          }, { onConflict: 'page_id,section_key' });
        }
      }

      const { data: maxRev } = await admin.from('cms_revisions').select('revision_number').eq('content_type', 'page').eq('content_id', pageId).order('revision_number', { ascending: false }).limit(1).maybeSingle();
      const nextRev = (maxRev?.revision_number || 0) + 1;
      const { data: newRev } = await admin.from('cms_revisions').insert({
        organization_id: orgId,
        content_type: 'page',
        content_id: pageId,
        revision_number: nextRev,
        snapshot_json: rev.snapshot_json,
        change_note: `Restored from revision #${rev.revision_number}`,
        is_published_snapshot: false,
        created_by: staff.userId,
      }).select('*').single();

      await admin.from('cms_publishing_events').insert({ organization_id: orgId, content_type: 'page', content_id: pageId, revision_id: newRev?.id, action: 'restore', actor_id: staff.userId });
      await admin.from('audit_logs').insert({ organization_id: orgId, actor_id: staff.userId, action: 'CMS_RESTORE_REVISION', entity_type: 'cms_page', entity_id: pageId, after_data_redacted: { restored_from: revId, new_revision: nextRev }, correlation_id: correlationId });

      return jsonSuccess({ page_id: pageId, new_revision_id: newRev?.id, revision_number: nextRev, status: 'draft' }, correlationId, 200, corsHeaders);
    }

    // 6. ADMINISTRATION: Invite Staff Users & Manage Roles (Super Admin ONLY)
    if (method === 'GET' && path === '/admin/users') {
      const denied = requirePerm(staff, 'admin.users.manage', correlationId, corsHeaders);
      if (denied) return denied;
      const { data: members = [] } = await admin
        .from('organization_members')
        .select('user_id, active, joined_at, profiles(id, display_name, email, phone, active, mfa_enforced)')
        .eq('organization_id', orgId);
      const { data: roleRows = [] } = await admin.from('user_roles').select('user_id, role, granted_at').eq('organization_id', orgId);

      const rolesByUser = new Map<string, string[]>();
      for (const r of roleRows || []) {
        const list = rolesByUser.get(r.user_id) || [];
        list.push(r.role);
        rolesByUser.set(r.user_id, list);
      }

      const users = (members || []).map((m: Record<string, unknown>) => ({
        user_id: m.user_id,
        membership_active: m.active,
        joined_at: m.joined_at,
        profile: m.profiles,
        roles: rolesByUser.get(String(m.user_id)) || [],
      }));

      return jsonSuccess({ users }, correlationId, 200, corsHeaders);
    }

    if (method === 'POST' && path === '/admin/users') {
      const denied = requirePerm(staff, 'admin.users.manage', correlationId, corsHeaders);
      if (denied) return denied;
      const body = await req.json();
      const email = normalizeEmail(body.email);
      const displayName = sanitizePlainText(body.display_name, 120);
      const roles = Array.isArray(body.roles) ? body.roles : [];

      if (!email || !displayName || roles.length === 0) {
        return jsonError('VALIDATION_ERROR', 'Email, display name, and at least one role are required.', correlationId, 422, undefined, corsHeaders);
      }

      const { data: invited, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { display_name: displayName },
      });
      if (invErr || !invited?.user) {
        return jsonError('INVITE_FAILED', invErr?.message || 'Unable to invite staff user.', correlationId, 400, undefined, corsHeaders);
      }

      const userId = invited.user.id;
      await admin.from('profiles').upsert({ id: userId, display_name: displayName, email, active: true });
      await admin.from('organization_members').upsert({ organization_id: orgId, user_id: userId, active: true }, { onConflict: 'organization_id,user_id' });
      for (const role of roles) {
        await admin.from('user_roles').upsert({ organization_id: orgId, user_id: userId, role, granted_by: staff.userId }, { onConflict: 'organization_id,user_id,role' });
      }
      await admin.from('audit_logs').insert({
        organization_id: orgId,
        actor_id: staff.userId,
        action: 'INVITE_STAFF_USER',
        entity_type: 'user',
        entity_id: userId,
        after_data_redacted: { email_domain: email.split('@')[1], roles },
        correlation_id: correlationId,
      });

      return jsonSuccess({ user_id: userId, email, roles }, correlationId, 201, corsHeaders);
    }

    // 7. REPORTS
    if (method === 'GET' && path.startsWith('/reports/')) {
      const denied = requirePerm(staff, 'crm.reports.read', correlationId, corsHeaders);
      if (denied) return denied;
      const reportName = path.replace('/reports/', '');
      const { limit, offset } = parsePagination(url);

      if (reportName === 'overdue_activities') {
        const { data: rows = [] } = await admin
          .from('activities')
          .select('id, type, subject, due_at, assigned_to, lead_id')
          .eq('organization_id', orgId)
          .eq('task_status', 'open')
          .lt('due_at', new Date().toISOString())
          .order('due_at', { ascending: true })
          .range(offset, offset + limit - 1);
        return jsonSuccess({ report: reportName, rows }, correlationId, 200, corsHeaders);
      }

      if (reportName === 'leads_by_source') {
        const { data: rows = [] } = await admin.from('leads').select('source, status, created_at').eq('organization_id', orgId).is('archived_at', null);
        return jsonSuccess({ report: reportName, rows }, correlationId, 200, corsHeaders);
      }

      if (reportName === 'opportunities_pipeline') {
        const { data: rows = [] } = await admin.from('opportunities').select('stage, service_type, estimated_value, currency, probability, loss_reason').eq('organization_id', orgId).is('archived_at', null);
        return jsonSuccess({ report: reportName, rows }, correlationId, 200, corsHeaders);
      }

      if (reportName === 'audits_summary') {
        const { data: rows = [] } = await admin.from('audit_requests').select('status, report_status, service_type, appointment_at').eq('organization_id', orgId).is('archived_at', null);
        return jsonSuccess({ report: reportName, rows }, correlationId, 200, corsHeaders);
      }

      return jsonError('NOT_FOUND', 'Unknown report name.', correlationId, 404, undefined, corsHeaders);
    }

    // Fallback for normalized contact/farm creation with server validation
    if (method === 'POST' && path === '/contacts') {
      const denied = requirePerm(staff, 'crm.contacts.write', correlationId, corsHeaders);
      if (denied) return denied;
      const body = await req.json();
      const email = normalizeEmail(body.email);
      const phone = normalizePhone(body.phone);
      const fullName = sanitizePlainText(body.full_name, 150) || null;
      if (!email && !phone) {
        return jsonError('VALIDATION_ERROR', 'At least one valid phone or email is required.', correlationId, 422, undefined, corsHeaders);
      }
      const { data, error } = await admin.from('contacts').insert({
        organization_id: orgId,
        full_name: fullName,
        phone_raw: phone?.raw ?? null,
        normalized_phone: phone?.normalized ?? null,
        email,
        organization_name: sanitizePlainText(body.organization_name, 150) || null,
        job_title: sanitizePlainText(body.job_title, 100) || null,
        notes: sanitizePlainText(body.notes, 2000) || null,
        created_by: staff.userId,
      }).select('*').single();
      if (error) throw error;
      return jsonSuccess({ contact: data }, correlationId, 201, corsHeaders);
    }

    if (method === 'POST' && path === '/farms') {
      const denied = requirePerm(staff, 'crm.farms.write', correlationId, corsHeaders);
      if (denied) return denied;
      const body = await req.json();
      const name = sanitizePlainText(body.name, 150);
      if (!name) return jsonError('VALIDATION_ERROR', 'Farm name is required.', correlationId, 422, { name: 'Required' }, corsHeaders);
      const parsed = parseFarmSize(body.area_raw || (body.area_value && body.area_unit ? `${body.area_value} ${body.area_unit}` : ''));
      const { data, error } = await admin.from('farms').insert({
        organization_id: orgId,
        name,
        area_value: parsed?.areaValue ?? (typeof body.area_value === 'number' && body.area_value > 0 ? body.area_value : null),
        area_unit: parsed?.areaUnit ?? body.area_unit ?? null,
        area_raw: parsed?.raw ?? (sanitizePlainText(body.area_raw, 100) || null),
        address: sanitizePlainText(body.address, 300) || null,
        district: sanitizePlainText(body.district, 100) || null,
        state: sanitizePlainText(body.state, 100) || null,
        current_activities: sanitizePlainText(body.current_activities, 300) || null,
        infrastructure_summary: sanitizePlainText(body.infrastructure_summary, 500) || null,
        notes: sanitizePlainText(body.notes, 2000) || null,
        created_by: staff.userId,
      }).select('*').single();
      if (error) throw error;
      return jsonSuccess({ farm: data }, correlationId, 201, corsHeaders);
    }

    // Masked lead view helper for roles without full phone visibility
    if (method === 'GET' && path === '/leads') {
      const denied = requirePerm(staff, 'crm.leads.read', correlationId, corsHeaders);
      if (denied) return denied;
      const { limit, offset } = parsePagination(url);
      const status = url.searchParams.get('status');
      const search = sanitizePlainText(url.searchParams.get('search'), 120);

      let q = admin
        .from('leads')
        .select('*, assigned_profile:profiles!leads_assigned_to_fkey(id, display_name)', { count: 'exact' })
        .eq('organization_id', orgId)
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (staff.roles.includes('sales_business_development') && !staff.roles.some((r) => ['super_admin', 'crm_manager', 'read_only_management'].includes(r)) && staff.salesScope === 'assigned') {
        q = q.eq('assigned_to', staff.userId);
      }
      if (status && status !== 'All') q = q.eq('status', status);
      if (search) q = q.or(`lead_number.ilike.%${search}%,full_name_snapshot.ilike.%${search}%,email_snapshot.ilike.%${search}%,normalized_phone_snapshot.ilike.%${search}%`);

      const { data: rows = [], count = 0, error } = await q;
      if (error) throw error;
      const showFull = canSeeFullPhone(staff.roles as StaffRole[]);
      const sanitized = (rows || []).map((l: Record<string, unknown>) => ({
        ...l,
        phone_snapshot: showFull ? l.phone_snapshot : maskPhone(l.phone_snapshot as string | null),
      }));
      return jsonSuccess({ leads: sanitized, total: count, limit, offset }, correlationId, 200, corsHeaders);
    }

    return jsonError('NOT_FOUND', `Route ${method} ${path} is not implemented.`, correlationId, 404, undefined, corsHeaders);
  } catch (err) {
    console.error(`[admin-api] Error on ${method} ${path} (${correlationId}):`, err instanceof Error ? err.message : 'unknown');
    return jsonError('INTERNAL_ERROR', 'An unexpected error occurred processing your request.', correlationId, 500, undefined, corsHeaders);
  }
});
