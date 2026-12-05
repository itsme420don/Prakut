import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, UserCheck, GitMerge } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatDateIST,
  formatIST,
  hasRole,
  LEAD_STATUSES,
  LEAD_TRANSITIONS,
  maskPhoneDisplay,
  PERMISSIONS,
} from '../lib/permissions';
import { callAdminApi, StaffSessionContext, writeAuditEvent } from '../lib/api';
import {
  AccessDenied,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  useUnsavedChangesWarning,
} from '../components/UiStates';

interface LeadRow {
  id: string;
  lead_number: string;
  full_name_snapshot: string | null;
  phone_snapshot: string | null;
  normalized_phone_snapshot: string | null;
  email_snapshot: string | null;
  contact_id: string | null;
  farm_id: string | null;
  source: string;
  source_detail: string | null;
  source_page: string | null;
  campaign: Record<string, string> | null;
  form_type: string | null;
  service_interest: string | null;
  farm_location_snapshot: string | null;
  farm_size_snapshot: string | null;
  current_crop_snapshot: string | null;
  message: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  duplicate_of: string | null;
  consent_status: string;
  consent_text_version: string | null;
  consented_at: string | null;
  closed_reason: string | null;
  internal_notes: string | null;
  created_at: string;
}

interface StaffMember {
  id: string;
  display_name: string;
  email: string;
}

export function LeadsPage({
  staff,
  globalSearch,
  onToast,
}: {
  staff: StaffSessionContext;
  globalSearch: string;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.LEADS_VIEW);
  const canEdit = hasRole(staff.roles, PERMISSIONS.LEADS_EDIT);
  const canAssign = hasRole(staff.roles, PERMISSIONS.LEADS_ASSIGN);
  const canMerge = hasRole(staff.roles, PERMISSIONS.LEADS_MERGE);
  const canExport = hasRole(staff.roles, PERMISSIONS.LEADS_EXPORT);

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const pageSize = 25;

  const [search, setSearch] = useState(globalSearch);
  const [statusFilter, setStatusFilter] = useState('All');
  const [serviceFilter, setServiceFilter] = useState('All');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [staffList, setStaffList] = useState<StaffMember[]>([]);

  const [selectedLead, setSelectedLead] = useState<LeadRow | null>(null);
  const [leadActivities, setLeadActivities] = useState<Array<{ id: string; type: string; subject: string; due_at: string | null; task_status: string; created_at: string }>>([]);
  const [assignmentHistory, setAssignmentHistory] = useState<Array<{ id: string; old_user_id: string | null; new_user_id: string | null; reason: string | null; changed_at: string }>>([]);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ full_name: '', phone: '', email: '', service_interest: 'Farm Health Audit', source: 'manual', location: '', size: '', message: '' });
  const [createDirty, setCreateDirty] = useState(false);

  const [pendingCloseStatus, setPendingCloseStatus] = useState<string | null>(null);
  const [newActivitySubject, setNewActivitySubject] = useState('');
  const [newActivityType, setNewActivityType] = useState('call');
  const [newActivityDue, setNewActivityDue] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');

  useUnsavedChangesWarning(createDirty && showCreateModal);

  useEffect(() => {
    setSearch(globalSearch);
    setPage(0);
  }, [globalSearch]);

  const loadStaff = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from('profiles').select('id, display_name, email').eq('active', true);
    setStaffList((data || []) as StaffMember[]);
  }, []);

  const loadLeads = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      let q = supabase
        .from('leads')
        .select('*', { count: 'exact' })
        .eq('organization_id', staff.organizationId)
        .is('archived_at', null)
        .order('created_at', { ascending: sortDir === 'asc' })
        .range(page * pageSize, page * pageSize + pageSize - 1);

      if (statusFilter !== 'All') q = q.eq('status', statusFilter);
      if (serviceFilter !== 'All') q = q.eq('service_interest', serviceFilter);
      if (search.trim()) {
        const s = search.trim().replace(/,/g, ' ');
        q = q.or(`lead_number.ilike.%${s}%,full_name_snapshot.ilike.%${s}%,email_snapshot.ilike.%${s}%,normalized_phone_snapshot.ilike.%${s}%`);
      }

      const { data, count, error: qErr } = await q;
      if (qErr) throw qErr;
      setLeads((data || []) as LeadRow[]);
      setTotal(count ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load leads.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId, sortDir, page, statusFilter, serviceFilter, search]);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const openDetail = async (lead: LeadRow) => {
    setSelectedLead(lead);
    setMergeTargetId(lead.duplicate_of || '');
    if (!supabase) return;
    const [actRes, histRes] = await Promise.all([
      supabase.from('activities').select('id, type, subject, due_at, task_status, created_at').eq('lead_id', lead.id).order('created_at', { ascending: false }),
      supabase.from('assignment_history').select('id, old_user_id, new_user_id, reason, changed_at').eq('entity_type', 'lead').eq('entity_id', lead.id).order('changed_at', { ascending: false }),
    ]);
    setLeadActivities(actRes.data || []);
    setAssignmentHistory(histRes.data || []);
  };

  const handleStatusUpdate = async (newStatus: string, closedReason?: string) => {
    if (!supabase || !selectedLead) return;
    try {
      const payload: Record<string, unknown> = { status: newStatus };
      if (closedReason !== undefined) payload.closed_reason = closedReason;
      const { data, error: upErr } = await supabase
        .from('leads')
        .update(payload)
        .eq('id', selectedLead.id)
        .select('*')
        .single();
      if (upErr) throw upErr;
      await writeAuditEvent(staff.organizationId, staff.userId, 'UPDATE_LEAD_STATUS', 'lead', selectedLead.id, { status: newStatus, closed_reason: closedReason });
      setSelectedLead(data as LeadRow);
      onToast(`Lead ${selectedLead.lead_number} updated to ${newStatus}.`);
      loadLeads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update lead status.', true);
    }
  };

  const handleAssign = async (newOwnerId: string) => {
    if (!supabase || !selectedLead) return;
    try {
      try {
        await callAdminApi(`/leads/${selectedLead.id}/assign`, {
          method: 'POST',
          body: { assigned_to: newOwnerId || null, reason: 'Assigned from CRM Leads screen' },
        });
      } catch {
        const { error: rpcErr } = await supabase.rpc('rpc_assign_lead', {
          p_lead_id: selectedLead.id,
          p_new_owner_id: newOwnerId || null,
          p_reason: 'Assigned from CRM Leads screen',
        });
        if (rpcErr) throw rpcErr;
      }
      onToast(`Lead ${selectedLead.lead_number} assigned.`);
      const updated = { ...selectedLead, assigned_to: newOwnerId || null };
      await openDetail(updated);
      loadLeads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Assignment failed.', true);
    }
  };

  const handleMergeDuplicate = async () => {
    if (!selectedLead || !mergeTargetId.trim()) return;
    try {
      await callAdminApi(`/leads/${selectedLead.id}/merge`, {
        method: 'POST',
        body: { primary_lead_id: mergeTargetId.trim() },
      });
      onToast(`Merged duplicate ${selectedLead.lead_number} into primary lead.`);
      setSelectedLead(null);
      loadLeads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Duplicate merge requires Admin API Edge Function.', true);
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedLead || !newActivitySubject.trim()) return;
    try {
      const { error: insErr } = await supabase.from('activities').insert({
        organization_id: staff.organizationId,
        type: newActivityType,
        subject: newActivitySubject.trim(),
        lead_id: selectedLead.id,
        contact_id: selectedLead.contact_id,
        farm_id: selectedLead.farm_id,
        assigned_to: selectedLead.assigned_to || staff.userId,
        due_at: newActivityDue ? new Date(newActivityDue).toISOString() : null,
        task_status: 'open',
        created_by: staff.userId,
      });
      if (insErr) throw insErr;
      setNewActivitySubject('');
      setNewActivityDue('');
      onToast('Activity logged.');
      openDetail(selectedLead);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to log activity.', true);
    }
  };

  const handleCreateOpportunityFromLead = async () => {
    if (!supabase || !selectedLead) return;
    try {
      const { data, error: oppErr } = await supabase
        .from('opportunities')
        .insert({
          organization_id: staff.organizationId,
          name: `${selectedLead.full_name_snapshot || selectedLead.email_snapshot || 'Farm'} — ${selectedLead.service_interest || 'Transformation'}`,
          lead_id: selectedLead.id,
          contact_id: selectedLead.contact_id,
          farm_id: selectedLead.farm_id,
          service_type: selectedLead.service_interest || 'Farm Health Audit',
          stage: 'discovery',
          owner_id: selectedLead.assigned_to || staff.userId,
          created_by: staff.userId,
        })
        .select('opportunity_number')
        .single();
      if (oppErr) throw oppErr;
      onToast(`Created opportunity ${data.opportunity_number}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create opportunity.', true);
    }
  };

  const handleExportCsv = async () => {
    try {
      const blob = await callAdminApi<Blob>('/exports/leads', {
        method: 'POST',
        body: { status: statusFilter },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `prakut_leads_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Permitted CSV export downloaded and audited.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'CSV export failed.', true);
    }
  };

  const handleCreateManualLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!createForm.email.trim() && !createForm.phone.trim()) {
      onToast('Provide at least an email or phone number.', true);
      return;
    }
    try {
      const { data, error: insErr } = await supabase
        .from('leads')
        .insert({
          organization_id: staff.organizationId,
          full_name_snapshot: createForm.full_name.trim() || null,
          phone_snapshot: createForm.phone.trim() || null,
          normalized_phone_snapshot: createForm.phone.trim() || null,
          email_snapshot: createForm.email.trim().toLowerCase() || null,
          source: createForm.source,
          service_interest: createForm.service_interest,
          farm_location_snapshot: createForm.location.trim() || null,
          farm_size_snapshot: createForm.size.trim() || null,
          message: createForm.message.trim() || null,
          assigned_to: staff.userId,
          created_by: staff.userId,
        })
        .select('lead_number')
        .single();
      if (insErr) throw insErr;
      setCreateDirty(false);
      setShowCreateModal(false);
      setCreateForm({ full_name: '', phone: '', email: '', service_interest: 'Farm Health Audit', source: 'manual', location: '', size: '', message: '' });
      onToast(`Created lead ${data.lead_number}.`);
      loadLeads();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create lead.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  const staffName = (id: string | null) => staffList.find((s) => s.id === id)?.display_name || 'Unassigned';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
          <div className="filter-row" style={{ flex: 1 }}>
            <input
              type="search"
              className="input"
              style={{ maxWidth: 260 }}
              placeholder="Search name, phone, email, ref..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
            <select
              className="select"
              style={{ maxWidth: 180 }}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="All">All Statuses</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
              ))}
            </select>
            <select
              className="select"
              style={{ maxWidth: 190 }}
              value={serviceFilter}
              onChange={(e) => {
                setServiceFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="All">All Services</option>
              <option value="Farm Health Audit">Farm Health Audit</option>
              <option value="Farm Management">Farm Management</option>
              <option value="Farm Development">Farm Development</option>
              <option value="Revenue Growth">Revenue Growth</option>
              <option value="Farm Due Diligence">Farm Due Diligence</option>
              <option value="Prakut One">Prakut One</option>
              <option value="Other">Other</option>
            </select>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            >
              Date: {sortDir === 'desc' ? 'Newest' : 'Oldest'}
            </button>
          </div>
          <div className="filter-row">
            {canExport && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv}>
                <Download size={15} /> Export CSV
              </button>
            )}
            {canEdit && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)}>
                <Plus size={15} /> New Lead
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorBanner message={error} onRetry={loadLeads} />
        ) : leads.length === 0 ? (
          <EmptyState
            title={search || statusFilter !== 'All' || serviceFilter !== 'All' ? 'No matching leads' : 'No leads yet'}
            description="No CRM leads match your current filter or permission scope."
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Lead #</th>
                    <th>Contact</th>
                    <th>Phone</th>
                    <th>Service</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Owner</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((l) => (
                    <tr key={l.id} onClick={() => openDetail(l)} style={{ cursor: 'pointer' }}>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        {l.lead_number}
                        {l.duplicate_of && <div className="badge badge-amber" style={{ marginTop: 4 }}>Possible Dup</div>}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{l.full_name_snapshot || '(Email-only enquiry)'}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{l.email_snapshot || '—'}</div>
                      </td>
                      <td className="mono">{maskPhoneDisplay(l.phone_snapshot, staff.roles)}</td>
                      <td>{l.service_interest || '—'}</td>
                      <td>{l.source}{l.source_page ? ` (${l.source_page})` : ''}</td>
                      <td><StatusBadge value={l.status} /></td>
                      <td>{staffName(l.assigned_to)}</td>
                      <td>{formatDateIST(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-cards">
              {leads.map((l) => (
                <div key={l.id} className="mobile-card" onClick={() => openDetail(l)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong className="mono">{l.lead_number}</strong>
                    <StatusBadge value={l.status} />
                  </div>
                  <div style={{ fontWeight: 600 }}>{l.full_name_snapshot || l.email_snapshot}</div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                    {l.service_interest} • {maskPhoneDisplay(l.phone_snapshot, staff.roles)}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                    Owner: {staffName(l.assigned_to)} • {formatDateIST(l.created_at)}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} of {total}
              </span>
              <div className="filter-row">
                <button type="button" className="btn btn-secondary btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={(page + 1) * pageSize >= total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Lead Detail Modal */}
      {selectedLead && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Lead detail">
          <div className="modal-box wide">
            <div className="modal-head">
              <div>
                <div className="mono" style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>{selectedLead.lead_number}</div>
                <h3>{selectedLead.full_name_snapshot || selectedLead.email_snapshot || 'Lead Detail'}</h3>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedLead(null)}>✕</button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div className="grid-2">
                <div className="card">
                  <div className="kpi-label">Contact &amp; Consent</div>
                  <p><strong>Email:</strong> {selectedLead.email_snapshot || '—'}</p>
                  <p><strong>Phone:</strong> {maskPhoneDisplay(selectedLead.phone_snapshot, staff.roles)}</p>
                  <p><strong>Source:</strong> {selectedLead.source} ({selectedLead.form_type || 'manual'}) {selectedLead.source_page || ''}</p>
                  <p><strong>Consent:</strong> {selectedLead.consent_status} {selectedLead.consent_text_version ? `(${selectedLead.consent_text_version})` : ''}</p>
                  <p><strong>Created:</strong> {formatIST(selectedLead.created_at)}</p>
                </div>

                <div className="card">
                  <div className="kpi-label">Farm Summary</div>
                  <p><strong>Service Interest:</strong> {selectedLead.service_interest || '—'}</p>
                  <p><strong>Location:</strong> {selectedLead.farm_location_snapshot || '—'}</p>
                  <p><strong>Submitted Size:</strong> {selectedLead.farm_size_snapshot || '—'}</p>
                  <p><strong>Crops / Activity:</strong> {selectedLead.current_crop_snapshot || '—'}</p>
                  <p><strong>Message:</strong> {selectedLead.message || '—'}</p>
                </div>
              </div>

              {/* Status & Assignment */}
              <div className="card">
                <div className="form-grid">
                  <div className="form-field">
                    <label>Status (<StatusBadge value={selectedLead.status} />)</label>
                    {canEdit ? (
                      <select
                        className="select"
                        value={selectedLead.status}
                        onChange={(e) => {
                          const next = e.target.value;
                          if (next === 'disqualified' || next === 'closed_lost') {
                            setPendingCloseStatus(next);
                          } else {
                            handleStatusUpdate(next);
                          }
                        }}
                      >
                        <option value={selectedLead.status}>{selectedLead.status.replace(/_/g, ' ')} (current)</option>
                        {(LEAD_TRANSITIONS[selectedLead.status] || []).map((st) => (
                          <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                        ))}
                      </select>
                    ) : (
                      <StatusBadge value={selectedLead.status} />
                    )}
                    {selectedLead.closed_reason && (
                      <small style={{ color: 'var(--danger)' }}>Closed reason: {selectedLead.closed_reason}</small>
                    )}
                  </div>

                  <div className="form-field">
                    <label><UserCheck size={13} /> Owner Assignment</label>
                    {canAssign ? (
                      <select
                        className="select"
                        value={selectedLead.assigned_to || ''}
                        onChange={(e) => handleAssign(e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {staffList.map((m) => (
                          <option key={m.id} value={m.id}>{m.display_name} ({m.email})</option>
                        ))}
                      </select>
                    ) : (
                      <div>{staffName(selectedLead.assigned_to)}</div>
                    )}
                  </div>
                </div>

                {canEdit && (
                  <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleCreateOpportunityFromLead}>
                      Create Opportunity
                    </button>
                  </div>
                )}
              </div>

              {/* Duplicate Review / Merge */}
              {(selectedLead.duplicate_of || canMerge) && (
                <div className="card">
                  <div className="kpi-label"><GitMerge size={13} /> Duplicate Review</div>
                  <div className="filter-row">
                    <input
                      className="input"
                      style={{ maxWidth: 320 }}
                      placeholder="Primary Lead UUID to merge into..."
                      value={mergeTargetId}
                      onChange={(e) => setMergeTargetId(e.target.value)}
                    />
                    {canMerge && (
                      <button type="button" className="btn btn-soil btn-sm" onClick={handleMergeDuplicate} disabled={!mergeTargetId.trim()}>
                        Merge into Primary Lead
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Activities Timeline */}
              <div className="card">
                <div className="kpi-label">Activities &amp; Follow-Ups</div>
                {canEdit && (
                  <form onSubmit={handleAddActivity} className="filter-row" style={{ marginBottom: 12 }}>
                    <select className="select" style={{ maxWidth: 130 }} value={newActivityType} onChange={(e) => setNewActivityType(e.target.value)}>
                      <option value="call">Call</option>
                      <option value="follow_up">Follow Up</option>
                      <option value="meeting">Meeting</option>
                      <option value="site_visit">Site Visit</option>
                      <option value="note">Note</option>
                      <option value="task">Task</option>
                    </select>
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 180 }}
                      placeholder="Activity subject..."
                      value={newActivitySubject}
                      onChange={(e) => setNewActivitySubject(e.target.value)}
                      required
                    />
                    <input
                      type="datetime-local"
                      className="input"
                      style={{ maxWidth: 210 }}
                      value={newActivityDue}
                      onChange={(e) => setNewActivityDue(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary btn-sm">Log Activity</button>
                  </form>
                )}
                {leadActivities.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>No activities recorded yet.</p>
                ) : (
                  leadActivities.map((a) => (
                    <div key={a.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between' }}>
                      <div>
                        <span className="mono" style={{ fontSize: '0.75rem', marginRight: 8 }}>[{a.type}]</span>
                        <strong>{a.subject}</strong>
                      </div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{formatIST(a.due_at || a.created_at)}</span>
                    </div>
                  ))
                )}
              </div>

              {/* Assignment History */}
              {assignmentHistory.length > 0 && (
                <div className="card">
                  <div className="kpi-label">Assignment History</div>
                  {assignmentHistory.map((h) => (
                    <div key={h.id} style={{ fontSize: '0.82rem', padding: '4px 0' }}>
                      {staffName(h.old_user_id)} → <strong>{staffName(h.new_user_id)}</strong> ({formatIST(h.changed_at)})
                      {h.reason ? ` — ${h.reason}` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Lead Modal */}
      {showCreateModal && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Create lead">
          <div className="modal-box">
            <div className="modal-head">
              <h3>New Manual Lead</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreateModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateManualLead}>
              <div className="modal-body form-grid">
                <div className="form-field">
                  <label>Full Name</label>
                  <input className="input" value={createForm.full_name} onChange={(e) => { setCreateForm({ ...createForm, full_name: e.target.value }); setCreateDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>Phone</label>
                  <input className="input" value={createForm.phone} onChange={(e) => { setCreateForm({ ...createForm, phone: e.target.value }); setCreateDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>Email</label>
                  <input type="email" className="input" value={createForm.email} onChange={(e) => { setCreateForm({ ...createForm, email: e.target.value }); setCreateDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>Service Interest</label>
                  <select className="select" value={createForm.service_interest} onChange={(e) => setCreateForm({ ...createForm, service_interest: e.target.value })}>
                    <option>Farm Health Audit</option>
                    <option>Farm Management</option>
                    <option>Farm Development</option>
                    <option>Revenue Growth</option>
                    <option>Farm Due Diligence</option>
                    <option>Prakut One</option>
                    <option>Other</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Farm Location</label>
                  <input className="input" value={createForm.location} onChange={(e) => setCreateForm({ ...createForm, location: e.target.value })} />
                </div>
                <div className="form-field">
                  <label>Farm Size</label>
                  <input className="input" placeholder="e.g. 25 acres" value={createForm.size} onChange={(e) => setCreateForm({ ...createForm, size: e.target.value })} />
                </div>
                <div className="form-field full">
                  <label>Notes / Message</label>
                  <textarea className="textarea" value={createForm.message} onChange={(e) => setCreateForm({ ...createForm, message: e.target.value })} />
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreateModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Create Lead</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingCloseStatus)}
        title={`Mark Lead as ${pendingCloseStatus?.replace(/_/g, ' ')}`}
        message="Closing or disqualifying a lead requires an explicit reason for reporting and audit history."
        confirmLabel="Confirm Status Change"
        danger
        requireReason
        reasonLabel="Closure / Disqualification Reason"
        onCancel={() => setPendingCloseStatus(null)}
        onConfirm={(reason) => {
          const st = pendingCloseStatus!;
          setPendingCloseStatus(null);
          handleStatusUpdate(st, reason);
        }}
      />
    </div>
  );
}
