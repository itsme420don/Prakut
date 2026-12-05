// Supabase Edge Function: GET /functions/v1/public-content
// Returns published CMS snapshots ONLY with allowlisted public fields, ETag, and cache headers.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';
import { getPublicContent } from '../_shared/cms-core.ts';
import type { PublicContentRepo } from '../_shared/cms-core.ts';
import { buildCorsHeaders, getAllowedOrigins, isOriginAllowed } from '../_shared/cors.ts';
import { jsonError, jsonSuccess } from '../_shared/response.ts';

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

  if (req.method !== 'GET') {
    return jsonError('METHOD_NOT_ALLOWED', 'GET method is required.', correlationId, 405, undefined, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !publishableKey) {
    return jsonError('SERVER_CONFIG_ERROR', 'Content endpoint is unavailable.', correlationId, 500, undefined, corsHeaders);
  }

  // Uses publishable/anon key deliberately so RLS guarantees only published CMS rows are readable
  const publicClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const repo: PublicContentRepo = {
    async getPublishedPageBySlug(slug) {
      const { data: page } = await publicClient
        .from('cms_pages')
        .select('id, slug, route_path, title, seo_title, meta_description, canonical_url, og_title, og_description, og_image_id, published_revision_id, published_at')
        .eq('slug', slug)
        .eq('status', 'published')
        .not('published_revision_id', 'is', null)
        .maybeSingle();

      if (!page) return null;

      let ogImageUrl: string | null = null;
      if (page.og_image_id) {
        const { data: media } = await publicClient
          .from('cms_media_assets')
          .select('storage_path')
          .eq('id', page.og_image_id)
          .eq('visibility', 'public')
          .maybeSingle();
        if (media?.storage_path) {
          ogImageUrl = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/cms-public-media/${media.storage_path}`;
        }
      }

      // Serve strictly from immutable published revision snapshot (ADR-005)
      const { data: rev } = await publicClient
        .from('cms_revisions')
        .select('snapshot_json')
        .eq('id', page.published_revision_id)
        .maybeSingle();

      const snapshot = (rev?.snapshot_json || {}) as Record<string, unknown>;
      const sections = Array.isArray(snapshot.sections) ? snapshot.sections : [];

      return {
        slug: String(snapshot.slug || page.slug),
        route_path: String(snapshot.route_path || page.route_path),
        title: String(snapshot.title || page.title),
        seo_title: (snapshot.seo_title as string | null) ?? page.seo_title,
        meta_description: (snapshot.meta_description as string | null) ?? page.meta_description,
        canonical_url: (snapshot.canonical_url as string | null) ?? page.canonical_url,
        og_title: (snapshot.og_title as string | null) ?? page.og_title,
        og_description: (snapshot.og_description as string | null) ?? page.og_description,
        og_image_url: ogImageUrl,
        sections: sections.map((s: Record<string, unknown>) => ({
          section_key: String(s.section_key || ''),
          section_type: String(s.section_type || ''),
          sort_order: Number(s.sort_order || 0),
          content_json: (s.content_json as Record<string, unknown>) || {},
        })),
        published_at: page.published_at,
      };
    },
    async getPublishedServiceBySlug(slug) {
      const { data } = await publicClient
        .from('cms_services')
        .select('slug, name, summary, body_json, cta_label, cta_url, featured, seo_title, meta_description')
        .eq('slug', slug)
        .eq('status', 'published')
        .maybeSingle();
      return data ?? null;
    },
    async listPublishedServices() {
      const { data } = await publicClient
        .from('cms_services')
        .select('slug, name, summary, body_json, cta_label, cta_url, featured, seo_title, meta_description')
        .eq('status', 'published')
        .order('sort_order', { ascending: true });
      return data ?? [];
    },
    async listPublishedFaqs() {
      const { data } = await publicClient
        .from('cms_faqs')
        .select('id, question, answer, category, sort_order')
        .eq('status', 'published')
        .order('sort_order', { ascending: true });
      return data ?? [];
    },
    async listActiveRedirects() {
      const { data } = await publicClient
        .from('cms_redirects')
        .select('from_path, to_path, status_code')
        .eq('active', true);
      return data ?? [];
    },
  };

  try {
    const url = new URL(req.url);
    const result = await getPublicContent(
      { type: url.searchParams.get('type'), slug: url.searchParams.get('slug') },
      repo,
    );

    if (result.errorCode) {
      return jsonError(result.errorCode, result.errorMessage || 'Not found.', correlationId, result.status, undefined, corsHeaders);
    }

    const cacheHeaders: Record<string, string> = {
      ...corsHeaders,
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
      'ETag': result.etag || '',
    };

    const ifNoneMatch = req.headers.get('if-none-match');
    if (result.etag && ifNoneMatch && ifNoneMatch === result.etag) {
      return new Response(null, { status: 304, headers: cacheHeaders });
    }

    return jsonSuccess(result.data, correlationId, 200, cacheHeaders);
  } catch (err) {
    console.error(`[public-content] Error (${correlationId}):`, err instanceof Error ? err.message : 'unknown');
    return jsonError('INTERNAL_ERROR', 'Unable to load published content.', correlationId, 500, undefined, corsHeaders);
  }
});
