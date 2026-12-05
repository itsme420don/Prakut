import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { AUDIT_STATUSES, formatIST, hasRole, PERMISSIONS } from '../lib/permissions';
import { callAdminApi, StaffSessionContext, writeAuditEvent } from '../lib/api';
import { AccessDenied, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

interface AuditRow {
  id: string;
  audit_number: string;
  service_type: string;
  appointment_at: string | null;
  status: string;
  assigned_auditor: string | null;
  report_status: string;
  private_report_path: string | null;
  outcome: string | null;
  location_notes: string | null;
  internal_notes: string | null;
  created_at: string;
}

export function AuditsPage({
  staff,
  onToast,
}: {
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.AUDITS_VIEW);
  const canEdit = hasRole(staff.roles, PERMISSIONS.AUDITS_EDIT);

  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [auditors, setAuditors] = useState<Array<{ id: string; display_name: string }>>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<AuditRow | null>(null);
  const [uploading, setUploading] = useState(false);

  const loadAudits = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      let q = supabase.from('audit_requests').select('*').eq('organization_id', staff.organizationId).is('archived_at', null).order('created_at', { ascending: false });
      if (statusFilter !== 'All') q = q.eq('status', statusFilter);
      const [aRes, pRes] = await Promise.all([
        q,
        supabase.from('profiles').select('id, display_name').eq('active', true),
      ]);
      if (aRes.error) throw aRes.error;
      setAudits((aRes.data || []) as AuditRow[]);
      setAuditors(pRes.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load farm audits.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId, statusFilter]);

  useEffect(() => {
    loadAudits();
  }, [loadAudits]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selected) return;
    try {
      const { data, error: err } = await supabase
        .from('audit_requests')
        .update({
          status: selected.status,
          appointment_at: selected.appointment_at ? new Date(selected.appointment_at).toISOString() : null,
          assigned_auditor: selected.assigned_auditor || null,
          report_status: selected.report_status,
          outcome: selected.outcome || null,
          location_notes: selected.location_notes || null,
          internal_notes: selected.internal_notes || null,
        })
        .eq('id', selected.id)
        .select('*')
        .single();
      if (err) throw err;
      await writeAuditEvent(staff.organizationId, staff.userId, 'UPDATE_AUDIT_REQUEST', 'audit_request', selected.id, { status: selected.status, report_status: selected.report_status });
      setSelected(data as AuditRow);
      onToast(`Audit ${selected.audit_number} saved.`);
      loadAudits();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleUploadReport = async (file: File) => {
    if (!supabase || !selected) return;
    if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onToast('Only PDF, JPG, PNG, or WEBP audit reports are allowed.', true);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      onToast('Report file exceeds 20 MB limit.', true);
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
      const path = `audits/${selected.id}/report_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('crm-private-docs').upload(path, file, { upsert: false, contentType: file.type });
      if (upErr) throw upErr;

      const { data, error: dbErr } = await supabase
        .from('audit_requests')
        .update({ private_report_path: path, report_status: 'ready' })
        .eq('id', selected.id)
        .select('*')
        .single();
      if (dbErr) throw dbErr;
      setSelected(data as AuditRow);
      onToast('Private audit report uploaded securely.');
      loadAudits();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', true);
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadReport = async () => {
    if (!supabase || !selected?.private_report_path) return;
    try {
      let signedUrl: string;
      try {
        const res = await callAdminApi<{ signed_url: string }>(`/audit-requests/${selected.id}/report-url`, { method: 'POST' });
        signedUrl = res.signed_url;
      } catch {
        const { data, error: sErr } = await supabase.storage.from('crm-private-docs').createSignedUrl(selected.private_report_path, 120);
        if (sErr || !data) throw sErr || new Error('Signed URL generation failed.');
        signedUrl = data.signedUrl;
      }
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to open private report.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  const auditorName = (id: string | null) => auditors.find((a) => a.id === id)?.display_name || 'Unassigned';

  return (
    <div className="card">
      <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
        <select className="select" style={{ maxWidth: 220 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Audit Statuses</option>
          {AUDIT_STATUSES.map((s) => (
            <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
          ))}
        </select>
        <span className="mono" style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>Times displayed in Asia/Kolkata (IST)</span>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadAudits} />
      ) : audits.length === 0 ? (
        <EmptyState title="No farm audit requests" description="Requests from the Farm Health Audit form will appear here." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Audit #</th>
                <th>Service</th>
                <th>Location / Notes</th>
                <th>Appointment (IST)</th>
                <th>Auditor</th>
                <th>Report</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id} onClick={() => setSelected(a)} style={{ cursor: 'pointer' }}>
                  <td className="mono" style={{ fontWeight: 600 }}>{a.audit_number}</td>
                  <td>{a.service_type}</td>
                  <td>{a.location_notes || '—'}</td>
                  <td>{formatIST(a.appointment_at)}</td>
                  <td>{auditorName(a.assigned_auditor)}</td>
                  <td><StatusBadge value={a.report_status} /></td>
                  <td><StatusBadge value={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head">
              <div>
                <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{selected.audit_number}</div>
                <h3>Farm Audit Request</h3>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body form-grid">
                <div className="form-field">
                  <label>Status</label>
                  <select className="select" disabled={!canEdit} value={selected.status} onChange={(e) => setSelected({ ...selected, status: e.target.value })}>
                    {AUDIT_STATUSES.map((s) => (
                      <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>Assigned Auditor</label>
                  <select className="select" disabled={!canEdit} value={selected.assigned_auditor || ''} onChange={(e) => setSelected({ ...selected, assigned_auditor: e.target.value || null })}>
                    <option value="">Unassigned</option>
                    {auditors.map((u) => (
                      <option key={u.id} value={u.id}>{u.display_name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>Appointment (Local IST)</label>
                  <input
                    type="datetime-local"
                    className="input"
                    disabled={!canEdit}
                    value={selected.appointment_at ? selected.appointment_at.slice(0, 16) : ''}
                    onChange={(e) => setSelected({ ...selected, appointment_at: e.target.value ? new Date(e.target.value).toISOString() : null })}
                  />
                </div>
                <div className="form-field">
                  <label>Report Status</label>
                  <select className="select" disabled={!canEdit} value={selected.report_status} onChange={(e) => setSelected({ ...selected, report_status: e.target.value })}>
                    <option value="not_started">Not Started</option>
                    <option value="in_progress">In Progress</option>
                    <option value="ready">Ready</option>
                    <option value="delivered">Delivered</option>
                  </select>
                </div>
                <div className="form-field full">
                  <label>Location / Access Notes</label>
                  <textarea className="textarea" disabled={!canEdit} value={selected.location_notes || ''} onChange={(e) => setSelected({ ...selected, location_notes: e.target.value })} />
                </div>
                <div className="form-field full">
                  <label>Outcome / Internal Notes (Never Public)</label>
                  <textarea className="textarea" disabled={!canEdit} value={selected.outcome || ''} onChange={(e) => setSelected({ ...selected, outcome: e.target.value })} />
                </div>
                <div className="form-field full">
                  <label>Private Audit Report (Private Storage)</label>
                  <div className="filter-row">
                    {selected.private_report_path && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadReport}>
                        <FileDown size={15} /> Open Signed URL (2 min TTL)
                      </button>
                    )}
                    {canEdit && (
                      <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                        <Upload size={15} /> {uploading ? 'Uploading...' : 'Upload Private Report'}
                        <input
                          type="file"
                          accept=".pdf,image/jpeg,image/png,image/webp"
                          hidden
                          disabled={uploading}
                          onChange={(e) => e.target.files?.[0] && handleUploadReport(e.target.files[0])}
                        />
                      </label>
                    )}
                  </div>
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-secondary" onClick={() => setSelected(null)}>Close</button>
                {canEdit && <button type="submit" className="btn btn-primary">Save Changes</button>}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
