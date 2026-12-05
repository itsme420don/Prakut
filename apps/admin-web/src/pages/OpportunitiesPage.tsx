import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileDown, Plus, Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateIST, hasRole, OPPORTUNITY_STAGES, PERMISSIONS } from '../lib/permissions';
import { callAdminApi, StaffSessionContext } from '../lib/api';
import { AccessDenied, ConfirmModal, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

interface OpportunityRow {
  id: string;
  opportunity_number: string;
  name: string;
  lead_id: string | null;
  contact_id: string | null;
  farm_id: string | null;
  service_type: string;
  stage: string;
  estimated_value: number;
  currency: string;
  probability: number;
  expected_close_date: string | null;
  owner_id: string | null;
  next_step: string | null;
  loss_reason: string | null;
  won_at: string | null;
  lost_at: string | null;
  created_at: string;
}

interface QuotationRow {
  id: string;
  quotation_number: string;
  opportunity_id: string;
  version_number: number;
  amount: number;
  currency: string;
  validity_date: string | null;
  status: string;
  private_file_path: string | null;
  notes: string | null;
  created_at: string;
}

export function OpportunitiesPage({
  mode,
  staff,
  onToast,
}: {
  mode: 'opportunities' | 'quotations';
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.OPPS_VIEW);
  const canEdit = hasRole(staff.roles, PERMISSIONS.OPPS_EDIT);
  const canConvert = hasRole(staff.roles, PERMISSIONS.OPPS_CONVERT);
  const canApproveQuote = hasRole(staff.roles, PERMISSIONS.QUOTATIONS_APPROVE);

  const [opps, setOpps] = useState<OpportunityRow[]>([]);
  const [quotes, setQuotes] = useState<QuotationRow[]>([]);
  const [stageFilter, setStageFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedOpp, setSelectedOpp] = useState<OpportunityRow | null>(null);
  const [confirmConvertOpp, setConfirmConvertOpp] = useState<OpportunityRow | null>(null);
  const [pendingLossStage, setPendingLossStage] = useState(false);

  const [showNewOpp, setShowNewOpp] = useState(false);
  const [newOpp, setNewOpp] = useState({ name: '', service_type: 'Farm Transformation', estimated_value: '0', expected_close_date: '' });

  const [quoteForm, setQuoteForm] = useState({ opportunity_id: '', amount: '', validity_date: '', notes: '' });
  const [showNewQuote, setShowNewQuote] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      let oq = supabase.from('opportunities').select('*').eq('organization_id', staff.organizationId).is('archived_at', null).order('created_at', { ascending: false });
      if (stageFilter !== 'All') oq = oq.eq('stage', stageFilter);
      const [oRes, qRes] = await Promise.all([
        oq,
        supabase.from('quotations').select('*').eq('organization_id', staff.organizationId).order('created_at', { ascending: false }),
      ]);
      if (oRes.error) throw oRes.error;
      if (qRes.error) throw qRes.error;
      setOpps((oRes.data || []) as OpportunityRow[]);
      setQuotes((qRes.data || []) as QuotationRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load opportunities.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId, stageFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateOpp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    try {
      const { data, error: err } = await supabase
        .from('opportunities')
        .insert({
          organization_id: staff.organizationId,
          name: newOpp.name.trim(),
          service_type: newOpp.service_type,
          estimated_value: Math.max(0, Number(newOpp.estimated_value) || 0),
          expected_close_date: newOpp.expected_close_date || null,
          owner_id: staff.userId,
          created_by: staff.userId,
        })
        .select('opportunity_number')
        .single();
      if (err) throw err;
      setShowNewOpp(false);
      onToast(`Opportunity ${data.opportunity_number} created.`);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create opportunity.', true);
    }
  };

  const handleUpdateOpp = async (patch: Record<string, unknown>) => {
    if (!supabase || !selectedOpp) return;
    try {
      const { data, error: err } = await supabase
        .from('opportunities')
        .update(patch)
        .eq('id', selectedOpp.id)
        .select('*')
        .single();
      if (err) throw err;
      setSelectedOpp(data as OpportunityRow);
      onToast(`Updated ${selectedOpp.opportunity_number}.`);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed.', true);
    }
  };

  const handleConvertWon = async (opp: OpportunityRow) => {
    if (!supabase) return;
    try {
      let res: { already_converted: boolean; project: { project_number: string } };
      try {
        res = await callAdminApi(`/opportunities/${opp.id}/convert`, { method: 'POST', body: {} });
      } catch {
        const { data, error: rpcErr } = await supabase.rpc('rpc_convert_won_opportunity', { p_opportunity_id: opp.id });
        if (rpcErr) throw rpcErr;
        res = data as { already_converted: boolean; project: { project_number: string } };
      }
      onToast(
        res.already_converted
          ? `Already converted earlier → ${res.project.project_number} (idempotent).`
          : `Converted Won opportunity to Project ${res.project.project_number}.`,
      );
      setConfirmConvertOpp(null);
      setSelectedOpp(null);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Conversion failed.', true);
    }
  };

  const handleCreateQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !quoteForm.opportunity_id) return;
    try {
      const existingVersions = quotes.filter((q) => q.opportunity_id === quoteForm.opportunity_id);
      const nextVersion = existingVersions.reduce((m, q) => Math.max(m, q.version_number), 0) + 1;
      const { data, error: err } = await supabase
        .from('quotations')
        .insert({
          organization_id: staff.organizationId,
          opportunity_id: quoteForm.opportunity_id,
          version_number: nextVersion,
          amount: Math.max(0, Number(quoteForm.amount) || 0),
          currency: 'INR',
          validity_date: quoteForm.validity_date || null,
          status: 'draft',
          notes: quoteForm.notes.trim() || null,
          created_by: staff.userId,
        })
        .select('quotation_number')
        .single();
      if (err) throw err;
      setShowNewQuote(false);
      onToast(`Quotation ${data.quotation_number} (v${nextVersion}) created.`);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create quotation.', true);
    }
  };

  const handleUploadQuotePdf = async (quote: QuotationRow, file: File) => {
    if (!supabase) return;
    if (file.type !== 'application/pdf') {
      onToast('Quotation document must be a PDF.', true);
      return;
    }
    try {
      const path = `quotations/${quote.opportunity_id}/${quote.quotation_number}_v${quote.version_number}.pdf`;
      const { error: upErr } = await supabase.storage.from('crm-private-docs').upload(path, file, { upsert: true, contentType: 'application/pdf' });
      if (upErr) throw upErr;
      await supabase.from('quotations').update({ private_file_path: path }).eq('id', quote.id);
      onToast('Quotation PDF uploaded to private storage.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', true);
    }
  };

  const handleOpenQuotePdf = async (quote: QuotationRow) => {
    if (!supabase || !quote.private_file_path) return;
    try {
      let url: string;
      try {
        const res = await callAdminApi<{ signed_url: string }>(`/quotations/${quote.id}/file-url`, { method: 'POST' });
        url = res.signed_url;
      } catch {
        const { data, error: sErr } = await supabase.storage.from('crm-private-docs').createSignedUrl(quote.private_file_path, 120);
        if (sErr || !data) throw sErr || new Error('Signed URL failed');
        url = data.signedUrl;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to open quotation file.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {mode === 'opportunities' ? (
        <div className="card">
          <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
            <select className="select" style={{ maxWidth: 220 }} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
              <option value="All">All Pipeline Stages</option>
              {OPPORTUNITY_STAGES.map((st) => (
                <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
              ))}
            </select>
            {canEdit && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNewOpp(true)}>
                <Plus size={15} /> New Opportunity
              </button>
            )}
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorBanner message={error} onRetry={loadData} />
          ) : opps.length === 0 ? (
            <EmptyState title="No opportunities yet" description="Create an opportunity from a qualified lead or directly here." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Opp #</th>
                    <th>Name</th>
                    <th>Service</th>
                    <th>Value (INR)</th>
                    <th>Prob</th>
                    <th>Stage</th>
                    <th>Close Date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {opps.map((o) => (
                    <tr key={o.id} onClick={() => setSelectedOpp(o)} style={{ cursor: 'pointer' }}>
                      <td className="mono" style={{ fontWeight: 600 }}>{o.opportunity_number}</td>
                      <td><strong>{o.name}</strong></td>
                      <td>{o.service_type}</td>
                      <td className="mono">{Number(o.estimated_value).toLocaleString('en-IN')}</td>
                      <td className="mono">{o.probability}%</td>
                      <td><StatusBadge value={o.stage} /></td>
                      <td>{formatDateIST(o.expected_close_date)}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        {canConvert && o.stage === 'won' && (
                          <button type="button" className="btn btn-soil btn-sm" onClick={() => setConfirmConvertOpp(o)}>
                            <CheckCircle2 size={14} /> Convert to Project
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="card">
          <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
            <h3>Quotations &amp; Proposals (Versioned File &amp; Status Tracking)</h3>
            {canEdit && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNewQuote(true)}>
                <Plus size={15} /> New Quotation Version
              </button>
            )}
          </div>

          {loading ? (
            <LoadingState />
          ) : quotes.length === 0 ? (
            <EmptyState title="No quotations yet" description="Track versioned proposal PDFs, amounts, and approval status linked to opportunities." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Quote #</th>
                    <th>Ver</th>
                    <th>Amount</th>
                    <th>Validity</th>
                    <th>Status</th>
                    <th>Private File</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => (
                    <tr key={q.id}>
                      <td className="mono" style={{ fontWeight: 600 }}>{q.quotation_number}</td>
                      <td className="mono">v{q.version_number}</td>
                      <td className="mono">{q.currency} {Number(q.amount).toLocaleString('en-IN')}</td>
                      <td>{formatDateIST(q.validity_date)}</td>
                      <td><StatusBadge value={q.status} /></td>
                      <td>
                        {q.private_file_path ? (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleOpenQuotePdf(q)}>
                            <FileDown size={14} /> Signed PDF
                          </button>
                        ) : canEdit ? (
                          <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                            <Upload size={14} /> Attach PDF
                            <input type="file" accept="application/pdf" hidden onChange={(e) => e.target.files?.[0] && handleUploadQuotePdf(q, e.target.files[0])} />
                          </label>
                        ) : '—'}
                      </td>
                      <td>
                        {canApproveQuote && q.status === 'internal_review' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              if (!supabase) return;
                              await supabase.from('quotations').update({ status: 'approved', approved_by: staff.userId, approved_at: new Date().toISOString() }).eq('id', q.id);
                              onToast(`Approved ${q.quotation_number}.`);
                              loadData();
                            }}
                          >
                            Approve
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {selectedOpp && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head">
              <div>
                <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{selectedOpp.opportunity_number}</div>
                <h3>{selectedOpp.name}</h3>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedOpp(null)}>✕</button>
            </div>
            <div className="modal-body form-grid">
              <div className="form-field">
                <label>Pipeline Stage</label>
                <select
                  className="select"
                  disabled={!canEdit}
                  value={selectedOpp.stage}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next === 'lost') {
                      setPendingLossStage(true);
                    } else {
                      handleUpdateOpp({ stage: next });
                    }
                  }}
                >
                  {OPPORTUNITY_STAGES.map((st) => (
                    <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Estimated Value (INR)</label>
                <input
                  type="number"
                  min="0"
                  className="input"
                  disabled={!canEdit}
                  value={selectedOpp.estimated_value}
                  onChange={(e) => setSelectedOpp({ ...selectedOpp, estimated_value: Number(e.target.value) })}
                />
              </div>
              <div className="form-field full">
                <label>Next Step</label>
                <input
                  className="input"
                  disabled={!canEdit}
                  value={selectedOpp.next_step || ''}
                  onChange={(e) => setSelectedOpp({ ...selectedOpp, next_step: e.target.value })}
                />
              </div>
              {selectedOpp.loss_reason && (
                <div className="form-field full">
                  <label>Loss Reason</label>
                  <p style={{ color: 'var(--danger)' }}>{selectedOpp.loss_reason}</p>
                </div>
              )}
            </div>
            <div className="modal-foot">
              {canConvert && selectedOpp.stage === 'won' && (
                <button type="button" className="btn btn-soil" onClick={() => setConfirmConvertOpp(selectedOpp)}>
                  Convert Won to Project
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleUpdateOpp({ estimated_value: selectedOpp.estimated_value, next_step: selectedOpp.next_step })}
                >
                  Save Details
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showNewOpp && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head"><h3>New Opportunity</h3><button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowNewOpp(false)}>✕</button></div>
            <form onSubmit={handleCreateOpp}>
              <div className="modal-body form-grid">
                <div className="form-field full"><label>Opportunity Name *</label><input className="input" required value={newOpp.name} onChange={(e) => setNewOpp({ ...newOpp, name: e.target.value })} /></div>
                <div className="form-field"><label>Service Type</label><input className="input" required value={newOpp.service_type} onChange={(e) => setNewOpp({ ...newOpp, service_type: e.target.value })} /></div>
                <div className="form-field"><label>Estimated Value (INR)</label><input type="number" min="0" className="input" value={newOpp.estimated_value} onChange={(e) => setNewOpp({ ...newOpp, estimated_value: e.target.value })} /></div>
                <div className="form-field full"><label>Expected Close Date</label><input type="date" className="input" value={newOpp.expected_close_date} onChange={(e) => setNewOpp({ ...newOpp, expected_close_date: e.target.value })} /></div>
              </div>
              <div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={() => setShowNewOpp(false)}>Cancel</button><button type="submit" className="btn btn-primary">Create</button></div>
            </form>
          </div>
        </div>
      )}

      {showNewQuote && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head"><h3>New Quotation Version</h3><button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowNewQuote(false)}>✕</button></div>
            <form onSubmit={handleCreateQuotation}>
              <div className="modal-body form-grid">
                <div className="form-field full">
                  <label>Opportunity *</label>
                  <select className="select" required value={quoteForm.opportunity_id} onChange={(e) => setQuoteForm({ ...quoteForm, opportunity_id: e.target.value })}>
                    <option value="">Select opportunity...</option>
                    {opps.map((o) => <option key={o.id} value={o.id}>{o.opportunity_number} — {o.name}</option>)}
                  </select>
                </div>
                <div className="form-field"><label>Amount (INR) *</label><input type="number" min="0" required className="input" value={quoteForm.amount} onChange={(e) => setQuoteForm({ ...quoteForm, amount: e.target.value })} /></div>
                <div className="form-field"><label>Validity Date</label><input type="date" className="input" value={quoteForm.validity_date} onChange={(e) => setQuoteForm({ ...quoteForm, validity_date: e.target.value })} /></div>
                <div className="form-field full"><label>Notes</label><textarea className="textarea" value={quoteForm.notes} onChange={(e) => setQuoteForm({ ...quoteForm, notes: e.target.value })} /></div>
              </div>
              <div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={() => setShowNewQuote(false)}>Cancel</button><button type="submit" className="btn btn-primary">Save Version</button></div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmConvertOpp)}
        title="Convert Won Opportunity to Client Project"
        message={`This will create a single idempotent Client Project linked to ${confirmConvertOpp?.opportunity_number} (${confirmConvertOpp?.name}) and audit the conversion.`}
        confirmLabel="Convert to Project"
        onCancel={() => setConfirmConvertOpp(null)}
        onConfirm={() => confirmConvertOpp && handleConvertWon(confirmConvertOpp)}
      />

      <ConfirmModal
        open={pendingLossStage}
        title="Mark Opportunity as Lost"
        message="Please record the loss reason for pipeline analytics and audit history."
        confirmLabel="Mark Lost"
        danger
        requireReason
        reasonLabel="Loss Reason"
        onCancel={() => setPendingLossStage(false)}
        onConfirm={(reason) => {
          setPendingLossStage(false);
          handleUpdateOpp({ stage: 'lost', loss_reason: reason });
        }}
      />
    </div>
  );
}
