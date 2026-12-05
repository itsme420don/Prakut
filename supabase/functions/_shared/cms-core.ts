// Core public CMS content read logic (03_CMS_Functional_Specification.md, 06_API_Specification.md).
// Strictly returns PUBLISHED snapshots only. Never exposes drafts, internal notes, editor identities, or CRM records.

export interface PublicPagePayload {
  slug: string;
  route_path: string;
  title: string;
  seo_title: string | null;
  meta_description: string | null;
  canonical_url: string | null;
  og_title: string | null;
  og_description: string | null;
  og_image_url: string | null;
  sections: Array<{
    section_key: string;
    section_type: string;
    sort_order: number;
    content_json: Record<string, unknown>;
  }>;
  published_at: string | null;
}

export interface PublicServicePayload {
  slug: string;
  name: string;
  summary: string;
  body_json: Record<string, unknown>;
  cta_label: string | null;
  cta_url: string | null;
  featured: boolean;
  seo_title: string | null;
  meta_description: string | null;
}

export interface PublicFaqPayload {
  id: string;
  question: string;
  answer: string;
  category: string;
  sort_order: number;
}

export interface PublicContentRepo {
  getPublishedPageBySlug(slug: string): Promise<PublicPagePayload | null>;
  getPublishedServiceBySlug(slug: string): Promise<PublicServicePayload | null>;
  listPublishedServices(): Promise<PublicServicePayload[]>;
  listPublishedFaqs(): Promise<PublicFaqPayload[]>;
  listActiveRedirects(): Promise<Array<{ from_path: string; to_path: string; status_code: number }>>;
}

export async function computeEtag(payload: unknown): Promise<string> {
  const raw = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 24);
  return `"${hashHex}"`;
}

export async function getPublicContent(
  query: { type?: string | null; slug?: string | null },
  repo: PublicContentRepo,
): Promise<{ status: number; data?: unknown; etag?: string; errorCode?: string; errorMessage?: string }> {
  const type = (query.type ?? 'bundle').trim().toLowerCase();
  const slug = (query.slug ?? '').trim().toLowerCase();

  if (type === 'page') {
    if (!slug) {
      return { status: 400, errorCode: 'MISSING_SLUG', errorMessage: 'Page slug is required.' };
    }
    const page = await repo.getPublishedPageBySlug(slug);
    if (!page) {
      return { status: 404, errorCode: 'NOT_FOUND', errorMessage: 'Content not found.' };
    }
    return { status: 200, data: { page }, etag: await computeEtag(page) };
  }

  if (type === 'service') {
    if (!slug) {
      return { status: 400, errorCode: 'MISSING_SLUG', errorMessage: 'Service slug is required.' };
    }
    const service = await repo.getPublishedServiceBySlug(slug);
    if (!service) {
      return { status: 404, errorCode: 'NOT_FOUND', errorMessage: 'Content not found.' };
    }
    return { status: 200, data: { service }, etag: await computeEtag(service) };
  }

  if (type === 'services') {
    const services = await repo.listPublishedServices();
    return { status: 200, data: { services }, etag: await computeEtag(services) };
  }

  if (type === 'faqs') {
    const faqs = await repo.listPublishedFaqs();
    return { status: 200, data: { faqs }, etag: await computeEtag(faqs) };
  }

  if (type === 'bundle') {
    const pageSlug = slug || 'homepage';
    const [page, services, faqs, redirects] = await Promise.all([
      repo.getPublishedPageBySlug(pageSlug),
      repo.listPublishedServices(),
      repo.listPublishedFaqs(),
      repo.listActiveRedirects(),
    ]);
    if (!page) {
      return { status: 404, errorCode: 'NOT_FOUND', errorMessage: 'Content not found.' };
    }
    const bundle = { page, services, faqs, redirects };
    return { status: 200, data: bundle, etag: await computeEtag(bundle) };
  }

  return { status: 400, errorCode: 'INVALID_TYPE', errorMessage: 'Unsupported content type.' };
}
