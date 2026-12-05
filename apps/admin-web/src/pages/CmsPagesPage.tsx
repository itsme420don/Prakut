import { useCallback, useEffect, useState } from 'react';
import { Eye, History, RotateCcw, Send, Globe, Archive } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatIST, hasRole, PERMISSIONS } from '../lib/permissions';
import { callAdminApi, StaffSessionContext } from '../lib/api';
import {
  AccessDenied,
  ConfirmModal,
  EmptyState,
  ErrorBanner,
  LoadingState,
  StatusBadge,
  useUnsavedChangesWarning,
} from '../components/UiStates';

interface CmsPageRow {
  id: string;
  slug: string;
  route_path: string;
  title: string;
  status: string;
  seo_title: string | null;
  meta_description: string | null;
  canonical_url: string | null;
  og_title: string | null;
  og_description: string | null;
  published_revision_id: string | null;
  published_at: string | null;
  updated_at: string;
}

interface CmsSectionRow {
  id?: string;
  section_key: string;
  section_type: 'hero' | 'rich_text' | 'service_cards' | 'image_text' | 'faq_list' | 'cta' | 'contact_details';
  sort_order: number;
  content_json: Record<string, unknown>;
  status?: string;
}

interface CmsRevisionRow {
  id: string;
  content_type: string;
  content_id: string;
  revision_number: number;
  snapshot_json: Record<string, unknown>;
  change_note: string | null;
  is_published_snapshot: boolean;
  created_at: string;
}

export function CmsPagesPage({
  mode,
  staff,
  onToast,
}: {
  mode: 'pages' | 'revisions';
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.CMS_MODULE);
  const canEdit = hasRole(staff.roles, PERMISSIONS.CMS_EDIT);
  const canPublish = hasRole(staff.roles, PERMISSIONS.CMS_PUBLISH);

  const [pages, setPages] = useState<CmsPageRow[]>([]);
  const [revisions, setRevisions] = useState<CmsRevisionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editingPage, setEditingPage] = useState<CmsPageRow | null>(null);
  const [sections, setSections] = useState<CmsSectionRow[]>([]);
  const [sectionRawMap, setSectionRawMap] = useState<Record<string, string>>({});
  const [changeNote, setChangeNote] = useState('');
  const [dirty, setDirty] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmUnpublishPage, setConfirmUnpublishPage] = useState<CmsPageRow | null>(null);

  useUnsavedChangesWarning(dirty && Boolean(editingPage));

  const loadData = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      const [pRes, rRes] = await Promise.all([
        supabase.from('cms_pages').select('*').eq('organization_id', staff.organizationId).order('route_path'),
        supabase.from('cms_revisions').select('*').eq('organization_id', staff.organizationId).order('created_at', { ascending: false }).limit(60),
      ]);
      if (pRes.error) throw pRes.error;
      if (rRes.error) throw rRes.error;
      setPages((pRes.data || []) as CmsPageRow[]);
      setRevisions((rRes.data || []) as CmsRevisionRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CMS pages.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openEditor = async (p: CmsPageRow) => {
    if (!supabase) return;
    setEditingPage(p);
    setDirty(false);
    setChangeNote('');
    const { data } = await supabase.from('cms_page_sections').select('*').eq('page_id', p.id).order('sort_order');
    const list = (data || []) as CmsSectionRow[];
    setSections(list);
    const rawMap: Record<string, string> = {};
    for (const s of list) rawMap[s.section_key] = JSON.stringify(s.content_json, null, 2);
    setSectionRawMap(rawMap);
  };

  const handleSaveDraft = async () => {
    if (!supabase || !editingPage) return;
    try {
      const parsedSections: CmsSectionRow[] = [];
      for (const s of sections) {
        const raw = sectionRawMap[s.section_key] ?? '{}';
        const json = JSON.parse(raw);
        if (JSON.stringify(json).match(/<\s*script|javascript\s*:/i)) {
          throw new Error(`Section "${s.section_key}" contains disallowed script content.`);
        }
        parsedSections.push({ ...s, content_json: json });
      }

      try {
        await callAdminApi(`/cms/pages/${editingPage.id}`, {
          method: 'PATCH',
          body: {
            title: editingPage.title,
            slug: editingPage.slug,
            seo_title: editingPage.seo_title,
            meta_description: editingPage.meta_description,
            canonical_url: editingPage.canonical_url,
            og_title: editingPage.og_title,
            og_description: editingPage.og_description,
            sections: parsedSections,
            change_note: changeNote || 'Draft saved from CMS editor',
          },
        });
      } catch {
        const { error: pErr } = await supabase
          .from('cms_pages')
          .update({
            title: editingPage.title,
            seo_title: editingPage.seo_title,
            meta_description: editingPage.meta_description,
            canonical_url: editingPage.canonical_url,
            og_title: editingPage.og_title,
            og_description: editingPage.og_description,
            status: 'draft',
            updated_by: staff.userId,
          })
          .eq('id', editingPage.id);
        if (pErr) throw pErr;
        for (const ps of parsedSections) {
          await supabase.from('cms_page_sections').upsert(
            {
              organization_id: staff.organizationId,
              page_id: editingPage.id,
              section_key: ps.section_key,
              section_type: ps.section_type,
              sort_order: ps.sort_order,
              content_json: ps.content_json,
              status: 'draft',
              updated_by: staff.userId,
            },
            { onConflict: 'page_id,section_key' },
          );
        }
      }

      setDirty(false);
      onToast(`Saved draft for ${editingPage.title} (does not change live public site until published).`);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to save draft.', true);
    }
  };

  const handleSubmitReview = async () => {
    if (!supabase || !editingPage) return;
    try {
      await supabase.from('cms_pages').update({ status: 'in_review', updated_by: staff.userId }).eq('id', editingPage.id);
      await supabase.from('cms_publishing_events').insert({
        organization_id: staff.organizationId,
        content_type: 'page',
        content_id: editingPage.id,
        action: 'submit_review',
        actor_id: staff.userId,
      });
      setEditingPage({ ...editingPage, status: 'in_review' });
      onToast('Submitted page for Publisher review.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Submit for review failed.', true);
    }
  };

  const handlePublish = async (p: CmsPageRow) => {
    if (!supabase) return;
    try {
      try {
        await callAdminApi(`/cms/pages/${p.id}/publish`, { method: 'POST', body: { change_note: changeNote || 'Published via CMS' } });
      } catch {
        const { error: rpcErr } = await supabase.rpc('rpc_publish_cms_page', {
          p_page_id: p.id,
          p_change_note: changeNote || 'Published via CMS',
        });
        if (rpcErr) throw rpcErr;
      }
      onToast(`Published ${p.title}. Public content endpoint now serves this immutable revision.`);
      setEditingPage(null);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Publish failed.', true);
    }
  };

  const handleUnpublish = async (p: CmsPageRow, reason: string) => {
    if (!supabase) return;
    try {
      try {
        await callAdminApi(`/cms/pages/${p.id}/unpublish`, { method: 'POST', body: { reason } });
      } catch {
        const { error: rpcErr } = await supabase.rpc('rpc_unpublish_cms_page', { p_page_id: p.id, p_reason: reason });
        if (rpcErr) throw rpcErr;
      }
      onToast(`Unpublished ${p.title}. Historical revisions remain intact.`);
      setConfirmUnpublishPage(null);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unpublish failed.', true);
    }
  };

  const handleRestoreRevision = async (rev: CmsRevisionRow) => {
    if (!supabase) return;
    try {
      try {
        await callAdminApi(`/cms/pages/${rev.content_id}/restore/${rev.id}`, { method: 'POST', body: {} });
      } catch {
        const { error: rpcErr } = await supabase.rpc('rpc_restore_cms_revision', {
          p_page_id: rev.content_id,
          p_revision_id: rev.id,
          p_change_note: `Restored revision #${rev.revision_number}`,
        });
        if (rpcErr) throw rpcErr;
      }
      onToast(`Restored revision #${rev.revision_number} as a new draft (immutable history preserved).`);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Restore failed.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {mode === 'pages' ? (
        <div className="card">
          <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
            <h3>Website Pages (Preserving Existing URLs &amp; Structure)</h3>
          </div>
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorBanner message={error} onRetry={loadData} />
          ) : pages.length === 0 ? (
            <EmptyState title="No CMS pages configured" description="Seeded public pages will appear here." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Page</th>
                    <th>Route</th>
                    <th>Slug</th>
                    <th>Status</th>
                    <th>Last Published</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pages.map((p) => (
                    <tr key={p.id}>
                      <td><strong>{p.title}</strong></td>
                      <td className="mono">{p.route_path}</td>
                      <td className="mono">{p.slug}</td>
                      <td><StatusBadge value={p.status} /></td>
                      <td>{formatIST(p.published_at)}</td>
                      <td>
                        <div className="filter-row">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditor(p)}>
                            {canEdit ? 'Edit / Preview' : 'View'}
                          </button>
                          {canPublish && (
                            <>
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => handlePublish(p)}>
                                <Globe size={14} /> Publish
                              </button>
                              {p.status === 'published' && (
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmUnpublishPage(p)}>
                                  <Archive size={14} /> Unpublish
                                </button>
                              )}
                            </>
                          )}
                        </div>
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
            <h3><History size={16} /> Immutable Revision History</h3>
          </div>
          {loading ? <LoadingState /> : revisions.length === 0 ? (
            <EmptyState title="No revisions yet" description="Revisions are created automatically on draft save and publication." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Rev #</th><th>Type</th><th>Note</th><th>Published Snapshot</th><th>Created (IST)</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {revisions.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">#{r.revision_number}</td>
                      <td className="mono">{r.content_type}</td>
                      <td>{r.change_note || '—'}</td>
                      <td>{r.is_published_snapshot ? <StatusBadge value="published" /> : 'Draft'}</td>
                      <td>{formatIST(r.created_at)}</td>
                      <td>
                        {canEdit && r.content_type === 'page' && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleRestoreRevision(r)}>
                            <RotateCcw size={14} /> Restore as Draft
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

      {/* Structured Page Editor Modal */}
      {editingPage && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box wide">
            <div className="modal-head">
              <div>
                <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{editingPage.route_path}</div>
                <h3>Edit Page: {editingPage.title}</h3>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingPage(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-grid">
                <div className="form-field">
                  <label>Page Title</label>
                  <input className="input" disabled={!canEdit} value={editingPage.title} onChange={(e) => { setEditingPage({ ...editingPage, title: e.target.value }); setDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>Slug (Publisher/Admin Only)</label>
                  <input className="input" disabled={!canPublish} value={editingPage.slug} onChange={(e) => { setEditingPage({ ...editingPage, slug: e.target.value }); setDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>SEO Title</label>
                  <input className="input" disabled={!canEdit} value={editingPage.seo_title || ''} onChange={(e) => { setEditingPage({ ...editingPage, seo_title: e.target.value }); setDirty(true); }} />
                </div>
                <div className="form-field">
                  <label>Canonical URL</label>
                  <input className="input" disabled={!canEdit} value={editingPage.canonical_url || ''} onChange={(e) => { setEditingPage({ ...editingPage, canonical_url: e.target.value }); setDirty(true); }} />
                </div>
                <div className="form-field full">
                  <label>Meta Description</label>
                  <textarea className="textarea" disabled={!canEdit} value={editingPage.meta_description || ''} onChange={(e) => { setEditingPage({ ...editingPage, meta_description: e.target.value }); setDirty(true); }} />
                </div>
              </div>

              <div>
                <div className="kpi-label">Structured Page Sections (Schema-Validated JSONB)</div>
                {sections.length === 0 ? (
                  <p style={{ fontSize: '0.86rem', color: 'var(--muted)' }}>No editable sections mapped for this page yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {sections.map((s) => (
                      <div key={s.section_key} className="card">
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                          <strong className="mono">{s.section_key}</strong>
                          <span className="badge badge-gray">{s.section_type}</span>
                        </div>
                        <textarea
                          className="textarea mono"
                          style={{ minHeight: 140, fontSize: '0.8rem' }}
                          disabled={!canEdit}
                          value={sectionRawMap[s.section_key] ?? ''}
                          onChange={(e) => {
                            setSectionRawMap({ ...sectionRawMap, [s.section_key]: e.target.value });
                            setDirty(true);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {canEdit && (
                <div className="form-field">
                  <label>Revision Change Note</label>
                  <input className="input" placeholder="Summarize what changed..." value={changeNote} onChange={(e) => setChangeNote(e.target.value)} />
                </div>
              )}
            </div>
            <div className="modal-foot" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setPreviewOpen(true)}>
                <Eye size={15} /> Authenticated Draft Preview
              </button>
              {canEdit && (
                <>
                  <button type="button" className="btn btn-secondary" onClick={handleSaveDraft}>
                    Save Draft
                  </button>
                  <button type="button" className="btn btn-soil" onClick={handleSubmitReview}>
                    <Send size={14} /> Submit for Review
                  </button>
                </>
              )}
              {canPublish && (
                <button type="button" className="btn btn-primary" onClick={() => handlePublish(editingPage)}>
                  <Globe size={15} /> Approve &amp; Publish
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Authenticated Non-Indexable Draft Preview */}
      {previewOpen && editingPage && (
        <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Draft preview">
          <div className="modal-box wide">
            <div className="modal-head">
              <div>
                <span className="badge badge-amber">Draft Preview (Authenticated Only • Noindex)</span>
                <h3 style={{ marginTop: 6 }}>{editingPage.seo_title || editingPage.title}</h3>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPreviewOpen(false)}>Close Preview</button>
            </div>
            <div className="modal-body" style={{ background: '#F8F7F1', color: '#5D3A1A', fontFamily: 'IBM Plex Sans, sans-serif' }}>
              <p style={{ fontSize: '0.84rem', marginBottom: 16, borderBottom: '1px solid #D9D2C7', paddingBottom: 8 }}>
                <strong>Meta Description:</strong> {editingPage.meta_description || '—'}
              </p>
              {sections.map((s) => {
                let parsed: Record<string, unknown> = s.content_json;
                try { parsed = JSON.parse(sectionRawMap[s.section_key] || '{}'); } catch { /* fallback */ }
                return (
                  <div key={s.section_key} style={{ background: '#FAFAF8', border: '1px solid #D9D2C7', borderRadius: 8, padding: 18, marginBottom: 14 }}>
                    <div className="mono" style={{ fontSize: '0.72rem', color: '#1B7D3C', textTransform: 'uppercase', marginBottom: 6 }}>
                      {String(parsed.eyebrow || s.section_key)}
                    </div>
                    {Boolean(parsed.heading) && (
                      <h2 style={{ fontFamily: 'Fraunces, Georgia, serif', color: '#5D3A1A', marginBottom: 8 }}>{String(parsed.heading)}</h2>
                    )}
                    {Boolean(parsed.subheading || parsed.body) && (
                      <p style={{ color: '#6B5A47' }}>{String(parsed.subheading || parsed.body)}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmUnpublishPage)}
        title={`Unpublish ${confirmUnpublishPage?.title}`}
        message="This removes the page from the public content API without deleting its historical revisions."
        confirmLabel="Unpublish Page"
        danger
        requireReason
        reasonLabel="Unpublish Reason"
        onCancel={() => setConfirmUnpublishPage(null)}
        onConfirm={(reason) => confirmUnpublishPage && handleUnpublish(confirmUnpublishPage, reason)}
      />
    </div>
  );
}
