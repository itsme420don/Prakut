// Staff JWT verification, active membership check, and permission matrix for Edge Functions.

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

export type AppRole =
  | 'super_admin'
  | 'crm_manager'
  | 'sales_business_development'
  | 'farm_audit_ops_coordinator'
  | 'content_editor'
  | 'publisher'
  | 'read_only_management';

export interface StaffContext {
  userId: string;
  email: string;
  displayName: string;
  organizationId: string;
  roles: AppRole[];
  salesScope: 'assigned' | 'organization';
}

export function getServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    throw new Error('Server Supabase configuration is incomplete.');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function hasAnyRole(staff: StaffContext, allowed: AppRole[]): boolean {
  return staff.roles.some((r) => allowed.includes(r));
}

export async function requireStaffSession(
  req: Request,
  adminClient: SupabaseClient,
): Promise<{ staff?: StaffContext; error?: { code: string; message: string; status: number } }> {
  const authHeader = req.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { error: { code: 'UNAUTHORIZED', message: 'Authentication token is required.', status: 401 } };
  }

  const token = match[1].trim();
  const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { error: { code: 'UNAUTHORIZED', message: 'Invalid or expired staff session.', status: 401 } };
  }

  const user = userData.user;
  const { data: profile } = await adminClient
    .from('profiles')
    .select('id, display_name, email, active')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile || !profile.active) {
    return { error: { code: 'ACCOUNT_DISABLED', message: 'Your staff account is inactive.', status: 403 } };
  }

  const { data: membership } = await adminClient
    .from('organization_members')
    .select('organization_id, active')
    .eq('user_id', user.id)
    .eq('active', true)
    .limit(1)
    .maybeSingle();

  if (!membership) {
    return { error: { code: 'FORBIDDEN', message: 'No active organization membership found.', status: 403 } };
  }

  const { data: roleRows } = await adminClient
    .from('user_roles')
    .select('role')
    .eq('organization_id', membership.organization_id)
    .eq('user_id', user.id);

  const roles = (roleRows || []).map((r: { role: AppRole }) => r.role);
  if (roles.length === 0) {
    return { error: { code: 'FORBIDDEN', message: 'No staff role has been granted.', status: 403 } };
  }

  const { data: settings } = await adminClient
    .from('organization_settings')
    .select('sales_scope')
    .eq('organization_id', membership.organization_id)
    .maybeSingle();

  return {
    staff: {
      userId: user.id,
      email: profile.email || user.email || '',
      displayName: profile.display_name || 'Staff',
      organizationId: membership.organization_id,
      roles,
      salesScope: settings?.sales_scope === 'organization' ? 'organization' : 'assigned',
    },
  };
}
