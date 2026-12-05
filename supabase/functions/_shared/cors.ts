// Shared CORS helper with strict origin allowlist (08_Security_NFR_Deployment.md).

const DEFAULT_ORIGINS = [
  'https://prakut.com',
  'https://www.prakut.com',
  'http://localhost:5173',
  'http://localhost:8080',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:8080',
];

export function getAllowedOrigins(envValue?: string): string[] {
  if (!envValue || !envValue.trim()) {
    return DEFAULT_ORIGINS;
  }
  return envValue
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isOriginAllowed(origin: string | null, allowedOrigins: string[]): boolean {
  if (!origin) return true; // Non-browser server/curl requests have no Origin header
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.includes(normalized);
}

export function buildCorsHeaders(
  origin: string | null,
  allowedOrigins: string[],
  correlationId?: string,
  extraHeaders: Record<string, string> = {},
): Record<string, string> {
  const normalized = origin ? origin.trim().replace(/\/+$/, '') : '';
  const allowOrigin = normalized && allowedOrigins.includes(normalized)
    ? normalized
    : allowedOrigins[0] ?? 'https://prakut.com';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-correlation-id, if-none-match',
    'Vary': 'Origin',
    ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}),
    ...extraHeaders,
  };
}
