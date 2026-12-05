import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Link2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateIST, hasRole, maskPhoneDisplay, PERMISSIONS } from '../lib/permissions';
import { StaffSessionContext } from '../lib/api';
import { AccessDenied, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

interface ContactRow {
  id: string;
  full_name: string | null;
  phone_raw: string | null;
  normalized_phone: string | null;
  email: string | null;
  organization_name: string | null;
  job_title: string | null;
  preferred_contact_method: string;
  notes: string | null;
  status: string;
  created_at: string;
}

interface FarmRow {
  id: string;
  name: string;
  area_value: number | null;
  area_unit: string | null;
  area_raw: string | null;
  address: string | null;
  district: string | null;
  state: string | null;
  current_activities: string | null;
  infrastructure_summary: string | null;
  notes: string | null;
  status: string;
  created_at: string;
}

export function ContactsFarmsPage({
  mode,
  staff,
  globalSearch,
  onToast,
}: {
  mode: 'contacts' | 'farms';
  staff: StaffSessionContext;
  globalSearch: string;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = mode === 'contacts' ? hasRole(staff.roles, PERMISSIONS.CONTACTS_VIEW) : hasRole(staff.roles, PERMISSIONS.FARMS_VIEW);
  const canEdit = mode === 'contacts' ? hasRole(staff.roles, PERMISSIONS.CONTACTS_EDIT) : hasRole(staff.roles, PERMISSIONS.FARMS_EDIT);

  const [search, setSearch] = useState(globalSearch);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [farms, setFarms] = useState<FarmRow[]>([]);

  const [selectedContact, setSelectedContact] = useState<ContactRow | null>(null);
  const [selectedFarm, setSelectedFarm] = useState<FarmRow | null>(null);
  const [linkedRecords, setLinkedRecords] = useState<{ items: Array<{ label: string; meta: string }> }>({ items: [] });

  const [showCreate, setShowCreate] = useState(false);
  const [contactForm, setContactForm] = useState({ full_name: '', phone: '', email: '', organization_name: '', preferred_contact_method: 'phone', notes: '' });
  const [farmForm, setFarmForm] = useState({ name: '', area_value: '', area_unit: 'acre', area_raw: '', district: '', state: '', address: '', current_activities: '', notes: '' });
  const [linkContactId, setLinkContactId] = useState('');

  useEffect(() => {
    setSearch(globalSearch);
  }, [globalSearch]);

  const loadData = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      const [cRes, fRes] = await Promise.all([
        supabase.from('contacts').select('*').eq('organization_id', staff.organizationId).neq('status', 'archived').order('created_at', { ascending: false }).limit(100),
        supabase.from('farms').select('*').eq('organization_id', staff.organizationId).neq('status', 'archived').order('created_at', { ascending: false }).limit(100),
      ]);
      if (cRes.error) throw cRes.error;
      if (fRes.error) throw fRes.error;
      setContacts((cRes.data || []) as ContactRow[]);
      setFarms((fRes.data || []) as FarmRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openContactDetail = async (c: ContactRow) => {
    setSelectedContact(c);
    setSelectedFarm(null);
    if (!supabase) return;
    const [fcRes, lRes, oRes] = await Promise.all([
      supabase.from('farm_contacts').select('relationship_type, farms(name, district, state)').eq('contact_id', c.id),
      supabase.from('leads').select('lead_number, service_interest, status').eq('contact_id', c.id),
      supabase.from('opportunities').select('opportunity_number, name, stage').eq('contact_id', c.id),
    ]);
    const items: Array<{ label: string; meta: string }> = [];
    for (const fc of (fcRes.data || []) as Array<Record<string, unknown>>) {
      const f = fc.farms as { name?: string; district?: string; state?: string } | null;
      items.push({ label: `Farm: ${f?.name || 'Unnamed'}`, meta: `${fc.relationship_type} — ${[f?.district, f?.state].filter(Boolean).join(', ')}` });
    }
    for (const l of lRes.data || []) {
      items.push({ label: `Lead ${l.lead_number}`, meta: `${l.service_interest || ''} (${l.status})` });
    }
    for (const o of oRes.data || []) {
      items.push({ label: `Opportunity ${o.opportunity_number}`, meta: `${o.name} (${o.stage})` });
    }
    setLinkedRecords({ items });
  };

  const openFarmDetail = async (f: FarmRow) => {
    setSelectedFarm(f);
    setSelectedContact(null);
    if (!supabase) return;
    const [fcRes, lRes, aRes, pRes] = await Promise.all([
      supabase.from('farm_contacts').select('relationship_type, contacts(full_name, email)').eq('farm_id', f.id),
      supabase.from('leads').select('lead_number, service_interest, status').eq('farm_id', f.id),
      supabase.from('audit_requests').select('audit_number, status').eq('farm_id', f.id),
      supabase.from('projects').select('project_number, name, status').eq('farm_id', f.id),
    ]);
    const items: Array<{ label: string; meta: string }> = [];
    for (const fc of (fcRes.data || []) as Array<Record<string, unknown>>) {
      const c = fc.contacts as { full_name?: string; email?: string } | null;
      items.push({ label: `Contact: ${c?.full_name || c?.email || 'Unnamed'}`, meta: String(fc.relationship_type) });
    }
    for (const l of lRes.data || []) items.push({ label: `Lead ${l.lead_number}`, meta: `${l.service_interest || ''} (${l.status})` });
    for (const a of aRes.data || []) items.push({ label: `Audit ${a.audit_number}`, meta: a.status });
    for (const p of pRes.data || []) items.push({ label: `Project ${p.project_number}`, meta: `${p.name} (${p.status})` });
    setLinkedRecords({ items });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    try {
      if (mode === 'contacts') {
        if (!contactForm.email.trim() && !contactForm.phone.trim()) {
          onToast('At least a phone or email is required.', true);
          return;
        }
        const { error: err } = await supabase.from('contacts').insert({
          organization_id: staff.organizationId,
          full_name: contactForm.full_name.trim() || null,
          phone_raw: contactForm.phone.trim() || null,
          normalized_phone: contactForm.phone.trim() || null,
          email: contactForm.email.trim().toLowerCase() || null,
          organization_name: contactForm.organization_name.trim() || null,
          preferred_contact_method: contactForm.preferred_contact_method,
          notes: contactForm.notes.trim() || null,
          created_by: staff.userId,
        });
        if (err) throw err;
        onToast('Contact created.');
      } else {
        const areaVal = farmForm.area_value ? Number(farmForm.area_value) : null;
        if (areaVal !== null && (!Number.isFinite(areaVal) || areaVal <= 0)) {
          onToast('Area value must be a positive number.', true);
          return;
        }
        const { error: err } = await supabase.from('farms').insert({
          organization_id: staff.organizationId,
          name: farmForm.name.trim(),
          area_value: areaVal,
          area_unit: areaVal ? farmForm.area_unit : null,
          area_raw: farmForm.area_raw.trim() || (areaVal ? `${areaVal} ${farmForm.area_unit}` : null),
          district: farmForm.district.trim() || null,
          state: farmForm.state.trim() || null,
          address: farmForm.address.trim() || null,
          current_activities: farmForm.current_activities.trim() || null,
          notes: farmForm.notes.trim() || null,
          created_by: staff.userId,
        });
        if (err) throw err;
        onToast('Farm created.');
      }
      setShowCreate(false);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', true);
    }
  };

  const handleLinkContactToFarm = async () => {
    if (!supabase || !selectedFarm || !linkContactId) return;
    try {
      const { error: err } = await supabase.from('farm_contacts').upsert(
        {
          organization_id: staff.organizationId,
          farm_id: selectedFarm.id,
          contact_id: linkContactId,
          relationship_type: 'owner',
        },
        { onConflict: 'farm_id,contact_id' },
      );
      if (err) throw err;
      onToast('Linked contact to farm.');
      setLinkContactId('');
      openFarmDetail(selectedFarm);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to link contact.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  const q = search.trim().toLowerCase();
  const filteredContacts = contacts.filter((c) => !q || [c.full_name, c.email, c.normalized_phone, c.organization_name].some((v) => v?.toLowerCase().includes(q)));
  const filteredFarms = farms.filter((f) => !q || [f.name, f.district, f.state, f.current_activities].some((v) => v?.toLowerCase().includes(q)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
          <input
            type="search"
            className="input"
            style={{ maxWidth: 320 }}
            placeholder={mode === 'contacts' ? 'Search contacts by name, phone, email...' : 'Search farms by name, district, crop...'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {canEdit && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
              <Plus size={15} /> New {mode === 'contacts' ? 'Contact' : 'Farm'}
            </button>
          )}
        </div>

        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorBanner message={error} onRetry={loadData} />
        ) : mode === 'contacts' ? (
          filteredContacts.length === 0 ? (
            <EmptyState title="No contacts found" description="Contacts are created automatically from enquiries or added manually by staff." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Organization</th>
                    <th>Preferred</th>
                    <th>Status</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContacts.map((c) => (
                    <tr key={c.id} onClick={() => openContactDetail(c)} style={{ cursor: 'pointer' }}>
                      <td><strong>{c.full_name || '(Email-only contact)'}</strong></td>
                      <td className="mono">{maskPhoneDisplay(c.normalized_phone || c.phone_raw, staff.roles)}</td>
                      <td>{c.email || '—'}</td>
                      <td>{c.organization_name || '—'}</td>
                      <td>{c.preferred_contact_method}</td>
                      <td><StatusBadge value={c.status} /></td>
                      <td>{formatDateIST(c.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredFarms.length === 0 ? (
          <EmptyState title="No farms found" description="Farms are linked to contacts, leads, audits, and projects." />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Farm Name</th>
                  <th>Area</th>
                  <th>Raw Submitted Size</th>
                  <th>District / State</th>
                  <th>Current Crops / Activity</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredFarms.map((f) => (
                  <tr key={f.id} onClick={() => openFarmDetail(f)} style={{ cursor: 'pointer' }}>
                    <td><strong>{f.name}</strong></td>
                    <td className="mono">{f.area_value ? `${f.area_value} ${f.area_unit || ''}` : '—'}</td>
                    <td>{f.area_raw || '—'}</td>
                    <td>{[f.district, f.state].filter(Boolean).join(', ') || f.address || '—'}</td>
                    <td>{f.current_activities || '—'}</td>
                    <td><StatusBadge value={f.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(selectedContact || selectedFarm) && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head">
              <h3>{selectedContact ? (selectedContact.full_name || selectedContact.email) : selectedFarm?.name}</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSelectedContact(null); setSelectedFarm(null); }}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {selectedContact && (
                <div className="card">
                  <p><strong>Email:</strong> {selectedContact.email || '—'}</p>
                  <p><strong>Phone:</strong> {maskPhoneDisplay(selectedContact.normalized_phone || selectedContact.phone_raw, staff.roles)}</p>
                  <p><strong>Organization:</strong> {selectedContact.organization_name || '—'}</p>
                  <p><strong>Notes:</strong> {selectedContact.notes || '—'}</p>
                </div>
              )}
              {selectedFarm && (
                <div className="card">
                  <p><strong>Parsed Area:</strong> {selectedFarm.area_value ? `${selectedFarm.area_value} ${selectedFarm.area_unit}` : 'Unparsed'}</p>
                  <p><strong>Original Size String:</strong> {selectedFarm.area_raw || '—'}</p>
                  <p><strong>Location:</strong> {[selectedFarm.address, selectedFarm.district, selectedFarm.state].filter(Boolean).join(', ') || '—'}</p>
                  <p><strong>Activities / Crops:</strong> {selectedFarm.current_activities || '—'}</p>
                  {canEdit && (
                    <div className="filter-row" style={{ marginTop: 12 }}>
                      <select className="select" style={{ flex: 1 }} value={linkContactId} onChange={(e) => setLinkContactId(e.target.value)}>
                        <option value="">Link another contact to this farm...</option>
                        {contacts.map((c) => (
                          <option key={c.id} value={c.id}>{c.full_name || c.email}</option>
                        ))}
                      </select>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={handleLinkContactToFarm} disabled={!linkContactId}>
                        <Link2 size={14} /> Link Contact
                      </button>
                    </div>
                  )}
                </div>
              )}
              <div className="card">
                <div className="kpi-label">Linked History &amp; Relationships</div>
                {linkedRecords.items.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>No linked records yet.</p>
                ) : (
                  linkedRecords.items.map((it, idx) => (
                    <div key={idx} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                      <strong>{it.label}</strong> <span style={{ color: 'var(--muted)', fontSize: '0.84rem' }}>— {it.meta}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head">
              <h3>New {mode === 'contacts' ? 'Contact' : 'Farm'}</h3>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreate(false)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body form-grid">
                {mode === 'contacts' ? (
                  <>
                    <div className="form-field"><label>Full Name</label><input className="input" value={contactForm.full_name} onChange={(e) => setContactForm({ ...contactForm, full_name: e.target.value })} /></div>
                    <div className="form-field"><label>Phone</label><input className="input" value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} /></div>
                    <div className="form-field"><label>Email</label><input type="email" className="input" value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} /></div>
                    <div className="form-field"><label>Organization</label><input className="input" value={contactForm.organization_name} onChange={(e) => setContactForm({ ...contactForm, organization_name: e.target.value })} /></div>
                    <div className="form-field full"><label>Notes</label><textarea className="textarea" value={contactForm.notes} onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })} /></div>
                  </>
                ) : (
                  <>
                    <div className="form-field full"><label>Farm Name *</label><input className="input" required value={farmForm.name} onChange={(e) => setFarmForm({ ...farmForm, name: e.target.value })} /></div>
                    <div className="form-field"><label>Numeric Area</label><input type="number" step="0.01" min="0.01" className="input" value={farmForm.area_value} onChange={(e) => setFarmForm({ ...farmForm, area_value: e.target.value })} /></div>
                    <div className="form-field">
                      <label>Area Unit</label>
                      <select className="select" value={farmForm.area_unit} onChange={(e) => setFarmForm({ ...farmForm, area_unit: e.target.value })}>
                        <option value="acre">acre</option>
                        <option value="hectare">hectare</option>
                        <option value="bigha">bigha</option>
                        <option value="gunta">gunta</option>
                        <option value="cent">cent</option>
                        <option value="sqft">sqft</option>
                        <option value="sqm">sqm</option>
                      </select>
                    </div>
                    <div className="form-field"><label>District</label><input className="input" value={farmForm.district} onChange={(e) => setFarmForm({ ...farmForm, district: e.target.value })} /></div>
                    <div className="form-field"><label>State</label><input className="input" value={farmForm.state} onChange={(e) => setFarmForm({ ...farmForm, state: e.target.value })} /></div>
                    <div className="form-field full"><label>Current Crops / Activities</label><input className="input" value={farmForm.current_activities} onChange={(e) => setFarmForm({ ...farmForm, current_activities: e.target.value })} /></div>
                  </>
                )}
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
