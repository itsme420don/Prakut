import { supabase, SUPABASE_URL } from './supabase';
import { AppRole } from './permissions';

export interface StaffProfile {
  id: string;
  display_name: string;
  email: string;
  phone: string | null;
  active: boolean;
  mfa_enforced: boolean;
}

export interface StaffSessionContext {
  userId: string;
  organizationId: string;
  profile: StaffProfile;
  roles: AppRole[];
}

export async function callAdminApi<T>(
  path: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; responseType?: 'json' | 'blob' } = {},
): Promise<T> {
  if (!supabase) throw new Error('Supabase client is not configured.');
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Your session has expired. Please sign in again.');

  const base = SUPABASE_URL.replace(/\/+$/, '');
  const res = await fetch(`${base}/functions/v1/admin-api/v1${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-correlation-id': crypto.randomUUID(),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (options.responseType === 'blob') {
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      throw new Error(errJson?.error?.message || `Export failed (HTTP ${res.status})`);
    }
    return (await res.blob()) as unknown as T;
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.error) {
    throw new Error(json?.error?.message || `Request failed (HTTP ${res.status})`);
  }
  return json.data as T;
}

export async function loadStaffSessionContext(userId: string): Promise<StaffSessionContext | null> {
  if (!supabase) return null;

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('id, display_name, email, phone, active, mfa_enforced')
    .eq('id', userId)
    .maybeSingle();

  if (profErr || !profile || !profile.active) return null;

  const { data: member } = await supabase
    .from('organization_members')
    .select('organization_id, active')
    .eq('user_id', userId)
    .eq('active', true)
    .limit(1)
    .maybeSingle();

  if (!member) return null;

  const { data: roleRows } = await supabase
    .from('user_roles')
    .select('role')
    .eq('organization_id', member.organization_id)
    .eq('user_id', userId);

  const roles = (roleRows || []).map((r) => r.role as AppRole);
  if (roles.length === 0) return null;

  return {
    userId,
    organizationId: member.organization_id,
    profile: profile as StaffProfile,
    roles,
  };
}

export async function writeAuditEvent(
  organizationId: string,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  afterDataRedacted: Record<string, unknown> = {},
) {
  if (!supabase) return;
  await supabase.from('audit_logs').insert({
    organization_id: organizationId,
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    after_data_redacted: afterDataRedacted,
    correlation_id: crypto.randomUUID(),
  });
}
