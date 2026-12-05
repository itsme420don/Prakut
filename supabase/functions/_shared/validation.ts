// Shared server-side input validation, normalization, farm size parsing, and CMS sanitization.

export const ALLOWED_FORM_TYPES = [
  'HOME_ASSESSMENT',
  'CONTACT_FORM',
  'FARM_HEALTH_AUDIT',
  'PRAKUT_ONE_INTEREST',
  'NEWSLETTER_SIGNUP',
] as const;

export type PublicFormType = (typeof ALLOWED_FORM_TYPES)[number];

export const ALLOWED_SOURCE_PAGES = [
  '/',
  '/index.html',
  '/index-2.html',
  '/farm-transformation.html',
  '/farm-operations.html',
  '/farm-health-audit.html',
  '/prakut-one.html',
  '/about.html',
  '/contact.html',
] as const;

export const ALLOWED_SERVICE_OPTIONS = [
  'Farm Health Audit',
  'Farm Management',
  'Farm Development',
  'Revenue Growth',
  'Farm Due Diligence',
  'Prakut One',
  'Other',
] as const;

export const AUDIT_TRIGGER_SERVICES = new Set<string>([
  'Farm Health Audit',
  'Farm Due Diligence',
]);

export const ALLOWED_CAMPAIGN_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;

export const ALLOWED_SECTION_TYPES = [
  'hero',
  'rich_text',
  'service_cards',
  'image_text',
  'faq_list',
  'cta',
  'contact_details',
] as const;

export type CmsSectionType = (typeof ALLOWED_SECTION_TYPES)[number];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function sanitizePlainText(value: unknown, maxLen = 1000): string {
  if (typeof value !== 'string') return '';
  // Strip control characters and angle-bracket tags to prevent stored HTML/XSS in text fields
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLen);
}

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254 || !EMAIL_RE.test(cleaned)) {
    return null;
  }
  return cleaned;
}

export interface NormalizedPhone {
  raw: string;
  normalized: string;
}

export function normalizePhone(value: unknown): NormalizedPhone | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim().slice(0, 40);
  if (!raw) return null;

  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    return null;
  }

  let normalized = '+' + digits;
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    normalized = '+91' + digits;
  } else if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]\d{9}$/.test(digits)) {
    normalized = '+91' + digits.slice(1);
  } else if (raw.startsWith('+')) {
    normalized = '+' + digits;
  }

  return { raw, normalized };
}

export interface ParsedFarmSize {
  raw: string;
  areaValue: number | null;
  areaUnit: 'acre' | 'hectare' | 'bigha' | 'sqft' | 'sqm' | 'gunta' | 'cent' | null;
}

const UNIT_MAP: Record<string, ParsedFarmSize['areaUnit']> = {
  acre: 'acre',
  acres: 'acre',
  ac: 'acre',
  hectare: 'hectare',
  hectares: 'hectare',
  ha: 'hectare',
  bigha: 'bigha',
  bighas: 'bigha',
  sqft: 'sqft',
  'sq.ft': 'sqft',
  sqm: 'sqm',
  'sq.m': 'sqm',
  gunta: 'gunta',
  guntas: 'gunta',
  cent: 'cent',
  cents: 'cent',
};

/**
 * Parses farm area ONLY when a single positive number and explicit known unit are clear.
 * Never guesses units or converts ambiguous strings (e.g. "25-30", "25").
 */
export function parseFarmSize(value: unknown): ParsedFarmSize | null {
  if (typeof value !== 'string') return null;
  const raw = sanitizePlainText(value, 100);
  if (!raw) return null;

  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(acres?|ac|hectares?|ha|bighas?|sq\.?ft|sq\.?m|guntas?|cents?)$/i);
  if (!match) {
    return { raw, areaValue: null, areaUnit: null };
  }

  const num = Number(match[1]);
  const unitKey = match[2].toLowerCase();
  const unit = UNIT_MAP[unitKey] ?? null;
  if (!Number.isFinite(num) || num <= 0 || num > 1000000 || !unit) {
    return { raw, areaValue: null, areaUnit: null };
  }

  return { raw, areaValue: Number(num.toFixed(2)), areaUnit: unit };
}

export function normalizeSourcePage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().split('?')[0].split('#')[0];
  const candidate = cleaned.startsWith('/') ? cleaned : '/' + cleaned;
  // Support deployments inside a subfolder by matching suffix against known pages
  const matched = ALLOWED_SOURCE_PAGES.find((p) => candidate === p || candidate.endsWith(p));
  return matched ?? null;
}

export function sanitizeCampaign(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, string> = {};
  for (const key of ALLOWED_CAMPAIGN_KEYS) {
    const raw = (value as Record<string, unknown>)[key];
    if (typeof raw === 'string' && raw.trim()) {
      out[key] = sanitizePlainText(raw, 120);
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return '****';
  return trimmed.slice(0, 3) + '****' + trimmed.slice(-3);
}

export function validateSafeUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  const val = url.trim();
  if (/^(javascript|data|vbscript):/i.test(val)) return false;
  if (val.startsWith('/') && !val.startsWith('//')) return true;
  if (/^[a-z0-9\-]+\.html(#.*)?$/i.test(val)) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function containsUnsafeMarkup(value: unknown): boolean {
  if (typeof value === 'string') {
    return /<\s*script|javascript\s*:|on[a-z]+\s*=|<\s*iframe|<\s*style/i.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(containsUnsafeMarkup);
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some(containsUnsafeMarkup);
  }
  return false;
}

export function validateCmsSectionContent(
  sectionType: CmsSectionType,
  content: unknown,
): { valid: boolean; error?: string } {
  if (!ALLOWED_SECTION_TYPES.includes(sectionType)) {
    return { valid: false, error: `Unsupported section type: ${sectionType}` };
  }
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return { valid: false, error: 'Section content must be a JSON object.' };
  }
  if (containsUnsafeMarkup(content)) {
    return { valid: false, error: 'Unsafe script, inline handler, or style markup is not permitted.' };
  }

  const obj = content as Record<string, unknown>;
  switch (sectionType) {
    case 'hero':
      if (typeof obj.heading !== 'string' || !obj.heading.trim()) {
        return { valid: false, error: 'Hero section requires a heading.' };
      }
      if (obj.primary_cta_url && !validateSafeUrl(obj.primary_cta_url)) {
        return { valid: false, error: 'Hero primary_cta_url is invalid.' };
      }
      if (obj.secondary_cta_url && !validateSafeUrl(obj.secondary_cta_url)) {
        return { valid: false, error: 'Hero secondary_cta_url is invalid.' };
      }
      return { valid: true };
    case 'cta':
      if (typeof obj.heading !== 'string' || !obj.heading.trim()) {
        return { valid: false, error: 'CTA section requires a heading.' };
      }
      if (obj.primary_cta_url && !validateSafeUrl(obj.primary_cta_url)) {
        return { valid: false, error: 'CTA primary_cta_url is invalid.' };
      }
      return { valid: true };
    case 'service_cards':
      if (!Array.isArray(obj.cards)) {
        return { valid: false, error: 'Service cards section requires a cards array.' };
      }
      for (const card of obj.cards) {
        if (!card || typeof card !== 'object' || typeof (card as Record<string, unknown>).title !== 'string') {
          return { valid: false, error: 'Each service card requires a title.' };
        }
        const ctaUrl = (card as Record<string, unknown>).cta_url;
        if (ctaUrl && !validateSafeUrl(ctaUrl)) {
          return { valid: false, error: 'Service card cta_url is invalid.' };
        }
      }
      return { valid: true };
    case 'contact_details':
      if (obj.whatsapp_url && !validateSafeUrl(obj.whatsapp_url)) {
        return { valid: false, error: 'Invalid whatsapp_url.' };
      }
      if (obj.instagram_url && !validateSafeUrl(obj.instagram_url)) {
        return { valid: false, error: 'Invalid instagram_url.' };
      }
      if (obj.linkedin_url && !validateSafeUrl(obj.linkedin_url)) {
        return { valid: false, error: 'Invalid linkedin_url.' };
      }
      return { valid: true };
    case 'rich_text':
    case 'image_text':
    case 'faq_list':
      return { valid: true };
    default:
      return { valid: false, error: 'Unknown section type.' };
  }
}
