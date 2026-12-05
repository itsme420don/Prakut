import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ALL_ROLES, AppRole, formatIST, hasRole, PERMISSIONS } from '../lib/permissions';
import { callAdminApi, StaffSessionContext, writeAuditEvent } from '../lib/api';
import { AccessDenied, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

export function AdminSettingsPage({
  mode,
  staff,
  onToast,
}: {
  mode: 'users' | 'config' | 'logs';
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canUsers = hasRole(staff.roles, PERMISSIONS.ADMIN_USERS);
  const canConfig = hasRole(staff.roles, PERMISSIONS.ADMIN_CONFIG);
  const canLogs = hasRole(staff.roles, PERMISSIONS.ADMIN_AUDIT_LOG);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [users, setUsers] = useState<Array<{ user_id: string; membership_active: boolean; profile: { display_name: string; email: string; active: boolean }; roles: AppRole[] }>>([]);
  const [settings, setSettings] = useState<{ sales_scope: string; duplicate_window_hours: number; lead_sla_hours: number; require_consent_checkbox: boolean; consent_text_version: string | null } | null>(null);
  const [logs, setLogs] = useState<Array<{ id: string; action: string; entity_type: string; after_data_redacted: Record<string, unknown> | null; created_at: string }>>([]);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<AppRole>('sales_business_development');

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    try {
      if (mode === 'users') {
        if (!canUsers) { setLoading(false); return; }
        const res = await callAdminApi<{ users: typeof users }>('/admin/users');
        setUsers(res.users);
      } else if (mode === 'config') {
        if (!canConfig) { setLoading(false); return; }
        const { data, error: err } = await supabase.from('organization_settings').select('*').eq('organization_id', staff.organizationId).single();
        if (err) throw err;
        setSettings(data);
      } else {
        if (!canLogs) { setLoading(false); return; }
        const { data, error: err } = await supabase.from('audit_logs').select('*').eq('organization_id', staff.organizationId).order('created_at', { ascending: false }).limit(100);
        if (err) throw err;
        setLogs(data || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administration data.');
    } finally {
      setLoading(false);
    }
  }, [mode, canUsers, canConfig, canLogs, staff.organizationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (mode === 'users' && !canUsers) return <AccessDenied message="User and role administration is restricted to Super Admin." />;
  if (mode === 'config' && !canConfig) return <AccessDenied />;
  if (mode === 'logs' && !canLogs) return <AccessDenied />;

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await callAdminApi('/admin/users', {
        method: 'POST',
        body: { email: inviteEmail.trim().toLowerCase(), display_name: inviteName.trim(), roles: [inviteRole] },
      });
      setInviteOpen(false);
      setInviteEmail('');
      setInviteName('');
      onToast('Staff invitation sent via Supabase Auth.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invite failed.', true);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !settings) return;
    try {
      const { error: err } = await supabase
        .from('organization_settings')
        .update({
          sales_scope: settings.sales_scope,
          duplicate_window_hours: settings.duplicate_window_hours,
          lead_sla_hours: settings.lead_sla_hours,
          require_consent_checkbox: settings.require_consent_checkbox,
          consent_text_version: settings.consent_text_version || null,
          updated_by: staff.userId,
        })
        .eq('organization_id', staff.organizationId);
      if (err) throw err;
      await writeAuditEvent(staff.organizationId, staff.userId, 'UPDATE_ORG_SETTINGS', 'organization_settings', staff.organizationId, settings);
      onToast('Configuration saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save settings.', true);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorBanner message={error} onRetry={loadData} />;

  if (mode === 'users') {
    return (
      <div className="card">
        <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
          <h3>Staff Accounts &amp; Role Grants (Invite-Only)</h3>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setInviteOpen(true)}>
            <UserPlus size={15} /> Invite Staff Member
          </button>
        </div>
        {users.length === 0 ? <EmptyState title="No staff members" description="Invite team members to grant access." /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.user_id}>
                    <td><strong>{u.profile?.display_name || '—'}</strong></td>
                    <td>{u.profile?.email || '—'}</td>
                    <td>{u.roles.map((r) => <StatusBadge key={r} value={r} />)}</td>
                    <td><StatusBadge value={u.membership_active && u.profile?.active ? 'active' : 'inactive'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {inviteOpen && (
          <div className="modal-overlay" role="dialog" aria-modal="true">
            <div className="modal-box">
              <div className="modal-head"><h3>Invite Staff Member</h3><button type="button" className="btn btn-secondary btn-sm" onClick={() => setInviteOpen(false)}>✕</button></div>
              <form onSubmit={handleInvite}>
                <div className="modal-body form-grid">
                  <div className="form-field full"><label>Display Name *</label><input className="input" required value={inviteName} onChange={(e) => setInviteName(e.target.value)} /></div>
                  <div className="form-field full"><label>Staff Email *</label><input type="email" className="input" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} /></div>
                  <div className="form-field full">
                    <label>Role *</label>
                    <select className="select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as AppRole)}>
                      {ALL_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label} — {r.description}</option>)}
                    </select>
                  </div>
                </div>
                <div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={() => setInviteOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary">Send Invite</button></div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'config' && settings) {
    return (
      <div className="card">
        <h3 style={{ marginBottom: 14 }}>Organization &amp; Pipeline Configuration</h3>
        <form onSubmit={handleSaveSettings} className="form-grid">
          <div className="form-field">
            <label>Sales Lead Visibility Scope</label>
            <select className="select" value={settings.sales_scope} onChange={(e) => setSettings({ ...settings, sales_scope: e.target.value })}>
              <option value="assigned">Assigned / Created Records Only (Least Privilege)</option>
              <option value="organization">Organization-Wide CRM Scope</option>
            </select>
          </div>
          <div className="form-field">
            <label>Duplicate Detection Window (Hours)</label>
            <input type="number" min="1" max="8760" className="input" value={settings.duplicate_window_hours} onChange={(e) => setSettings({ ...settings, duplicate_window_hours: Number(e.target.value) })} />
          </div>
          <div className="form-field">
            <label>New Lead Assignment SLA (Hours)</label>
            <input type="number" min="1" max="720" className="input" value={settings.lead_sla_hours} onChange={(e) => setSettings({ ...settings, lead_sla_hours: Number(e.target.value) })} />
          </div>
          <div className="form-field">
            <label>Approved Consent Version ID</label>
            <input className="input" placeholder="e.g. website-privacy-v1" value={settings.consent_text_version || ''} onChange={(e) => setSettings({ ...settings, consent_text_version: e.target.value })} />
          </div>
          <div className="form-field full">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none' }}>
              <input type="checkbox" checked={settings.require_consent_checkbox} onChange={(e) => setSettings({ ...settings, require_consent_checkbox: e.target.checked })} />
              Require explicit consent acceptance on public forms (enable only after owner-approved privacy copy is live)
            </label>
          </div>
          <div className="form-field full">
            <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Save Configuration</button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
        <h3>Append-Only System Audit Log</h3>
      </div>
      {logs.length === 0 ? <EmptyState title="No audit events" description="Sensitive operations are automatically recorded here." /> : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Timestamp (IST)</th><th>Action</th><th>Entity</th><th>Redacted Summary</th></tr></thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{formatIST(l.created_at)}</td>
                  <td className="mono" style={{ fontWeight: 600 }}>{l.action}</td>
                  <td className="mono">{l.entity_type}</td>
                  <td className="mono" style={{ fontSize: '0.78rem' }}>{JSON.stringify(l.after_data_redacted || {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
