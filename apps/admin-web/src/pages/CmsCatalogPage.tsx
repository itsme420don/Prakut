import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Plus, Upload } from 'lucide-react';
import { supabase, SUPABASE_URL } from '../lib/supabase';
import { hasRole, PERMISSIONS } from '../lib/permissions';
import { StaffSessionContext } from '../lib/api';
import { AccessDenied, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

const ALLOWED_MEDIA_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);

export function CmsCatalogPage({
  mode,
  staff,
  onToast,
}: {
  mode: 'services' | 'faqs' | 'media';
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.CMS_MODULE);
  const canEdit = hasRole(staff.roles, PERMISSIONS.CMS_EDIT);
  const canPublish = hasRole(staff.roles, PERMISSIONS.CMS_PUBLISH);

  const [services, setServices] = useState<Array<Record<string, unknown>>>([]);
  const [faqs, setFaqs] = useState<Array<Record<string, unknown>>>([]);
  const [media, setMedia] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showNew, setShowNew] = useState(false);
  const [svcForm, setSvcForm] = useState({ name: '', slug: '', summary: '', cta_label: '', cta_url: '', sort_order: '0' });
  const [faqForm, setFaqForm] = useState({ question: '', answer: '', category: 'General', sort_order: '0' });
  const [mediaAlt, setMediaAlt] = useState('');
  const [mediaCaption, setMediaCaption] = useState('');

  const loadData = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      if (mode === 'services') {
        const { data, error: err } = await supabase.from('cms_services').select('*').eq('organization_id', staff.organizationId).order('sort_order');
        if (err) throw err;
        setServices(data || []);
      } else if (mode === 'faqs') {
        const { data, error: err } = await supabase.from('cms_faqs').select('*').eq('organization_id', staff.organizationId).order('sort_order');
        if (err) throw err;
        setFaqs(data || []);
      } else {
        const { data, error: err } = await supabase.from('cms_media_assets').select('*').eq('organization_id', staff.organizationId).order('created_at', { ascending: false });
        if (err) throw err;
        setMedia(data || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load CMS data.');
    } finally {
      setLoading(false);
    }
  }, [canView, mode, staff.organizationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUploadMedia = async (file: File) => {
    if (!supabase) return;
    if (!ALLOWED_MEDIA_MIMES.has(file.type)) {
      onToast('Disallowed file type. Only JPG, PNG, WEBP, GIF, and PDF are allowed (SVG and executables rejected).', true);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onToast('Media asset exceeds 10 MB limit.', true);
      return;
    }
    try {
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `public/${Date.now()}_${cleanName}`;
      const { error: upErr } = await supabase.storage.from('cms-public-media').upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;

      const { error: dbErr } = await supabase.from('cms_media_assets').insert({
        organization_id: staff.organizationId,
        storage_bucket: 'cms-public-media',
        storage_path: path,
        original_filename: file.name,
        mime_type: file.type,
        byte_size: file.size,
        alt_text: mediaAlt.trim() || null,
        caption: mediaCaption.trim() || null,
        visibility: 'public',
        uploaded_by: staff.userId,
      });
      if (dbErr) throw dbErr;
      setMediaAlt('');
      setMediaCaption('');
      onToast('Public media asset uploaded.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.', true);
    }
  };

  const handleSaveNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    try {
      if (mode === 'services') {
        const cleanSlug = svcForm.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
        const { error: err } = await supabase.from('cms_services').insert({
          organization_id: staff.organizationId,
          name: svcForm.name.trim(),
          slug: cleanSlug,
          summary: svcForm.summary.trim(),
          cta_label: svcForm.cta_label.trim() || null,
          cta_url: svcForm.cta_url.trim() || null,
          sort_order: Number(svcForm.sort_order) || 0,
          status: 'draft',
          created_by: staff.userId,
          updated_by: staff.userId,
        });
        if (err) throw err;
        onToast('Service draft created.');
      } else if (mode === 'faqs') {
        const { error: err } = await supabase.from('cms_faqs').insert({
          organization_id: staff.organizationId,
          question: faqForm.question.trim(),
          answer: faqForm.answer.trim(),
          category: faqForm.category.trim() || 'General',
          sort_order: Number(faqForm.sort_order) || 0,
          status: 'draft',
          created_by: staff.userId,
          updated_by: staff.userId,
        });
        if (err) throw err;
        onToast('FAQ draft created.');
      }
      setShowNew(false);
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', true);
    }
  };

  const togglePublishStatus = async (table: 'cms_services' | 'cms_faqs', id: string, currentStatus: string) => {
    if (!supabase) return;
    const next = currentStatus === 'published' ? 'archived' : 'published';
    const { error: err } = await supabase.from(table).update({ status: next, updated_by: staff.userId }).eq('id', id);
    if (err) {
      onToast(err.message, true);
      return;
    }
    onToast(`Status updated to ${next}.`);
    loadData();
  };

  if (!canView) return <AccessDenied />;

  return (
    <div className="card">
      <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
        <h3>{mode === 'services' ? 'Services Catalogue' : mode === 'faqs' ? 'FAQs Manager' : 'Public Media Library'}</h3>
        {canEdit && mode !== 'media' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNew(true)}>
            <Plus size={15} /> Add {mode === 'services' ? 'Service' : 'FAQ'}
          </button>
        )}
      </div>

      {mode === 'media' && canEdit && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="filter-row">
            <input className="input" style={{ maxWidth: 240 }} placeholder="Alt text..." value={mediaAlt} onChange={(e) => setMediaAlt(e.target.value)} />
            <input className="input" style={{ maxWidth: 240 }} placeholder="Caption..." value={mediaCaption} onChange={(e) => setMediaCaption(e.target.value)} />
            <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
              <Upload size={15} /> Upload Image / PDF (Max 10 MB)
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" hidden onChange={(e) => e.target.files?.[0] && handleUploadMedia(e.target.files[0])} />
            </label>
          </div>
        </div>
      )}

      {loading ? <LoadingState /> : error ? <ErrorBanner message={error} onRetry={loadData} /> : mode === 'services' ? (
        services.length === 0 ? <EmptyState title="No services" description="Add a service draft." /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Slug</th><th>Summary</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {services.map((s) => (
                  <tr key={String(s.id)}>
                    <td><strong>{String(s.name)}</strong></td>
                    <td className="mono">{String(s.slug)}</td>
                    <td>{String(s.summary)}</td>
                    <td><StatusBadge value={String(s.status)} /></td>
                    <td>
                      {canPublish && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => togglePublishStatus('cms_services', String(s.id), String(s.status))}>
                          {s.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : mode === 'faqs' ? (
        faqs.length === 0 ? <EmptyState title="No FAQs" description="Add a FAQ entry." /> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Order</th><th>Question</th><th>Category</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {faqs.map((f) => (
                  <tr key={String(f.id)}>
                    <td className="mono">{String(f.sort_order)}</td>
                    <td><strong>{String(f.question)}</strong><div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>{String(f.answer)}</div></td>
                    <td>{String(f.category)}</td>
                    <td><StatusBadge value={String(f.status)} /></td>
                    <td>
                      {canPublish && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => togglePublishStatus('cms_faqs', String(f.id), String(f.status))}>
                          {f.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : media.length === 0 ? (
        <EmptyState title="No uploaded media assets" description="Upload approved public website imagery (JPG, PNG, WEBP, GIF, PDF). Private audit reports belong in Farm Audits." />
      ) : (
        <div className="grid-3">
          {media.map((m) => {
            const publicUrl = `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/cms-public-media/${String(m.storage_path)}`;
            return (
              <div key={String(m.id)} className="card">
                <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>{String(m.mime_type)}</div>
                <strong style={{ display: 'block', margin: '6px 0' }}>{String(m.original_filename)}</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: 10 }}>Alt: {String(m.alt_text || '—')}</div>
                <div className="filter-row">
                  <StatusBadge value={String(m.visibility)} />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(publicUrl);
                      onToast('Public media URL copied.');
                    }}
                  >
                    <Copy size={13} /> Copy URL
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showNew && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head"><h3>Add {mode === 'services' ? 'Service' : 'FAQ'}</h3><button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowNew(false)}>✕</button></div>
            <form onSubmit={handleSaveNew}>
              <div className="modal-body form-grid">
                {mode === 'services' ? (
                  <>
                    <div className="form-field"><label>Name *</label><input className="input" required value={svcForm.name} onChange={(e) => setSvcForm({ ...svcForm, name: e.target.value })} /></div>
                    <div className="form-field"><label>Slug *</label><input className="input" required value={svcForm.slug} onChange={(e) => setSvcForm({ ...svcForm, slug: e.target.value })} /></div>
                    <div className="form-field full"><label>Summary *</label><textarea className="textarea" required value={svcForm.summary} onChange={(e) => setSvcForm({ ...svcForm, summary: e.target.value })} /></div>
                    <div className="form-field"><label>CTA Label</label><input className="input" value={svcForm.cta_label} onChange={(e) => setSvcForm({ ...svcForm, cta_label: e.target.value })} /></div>
                    <div className="form-field"><label>CTA URL</label><input className="input" value={svcForm.cta_url} onChange={(e) => setSvcForm({ ...svcForm, cta_url: e.target.value })} /></div>
                  </>
                ) : (
                  <>
                    <div className="form-field full"><label>Question *</label><input className="input" required value={faqForm.question} onChange={(e) => setFaqForm({ ...faqForm, question: e.target.value })} /></div>
                    <div className="form-field full"><label>Answer *</label><textarea className="textarea" required value={faqForm.answer} onChange={(e) => setFaqForm({ ...faqForm, answer: e.target.value })} /></div>
                    <div className="form-field"><label>Category</label><input className="input" value={faqForm.category} onChange={(e) => setFaqForm({ ...faqForm, category: e.target.value })} /></div>
                    <div className="form-field"><label>Sort Order</label><input type="number" className="input" value={faqForm.sort_order} onChange={(e) => setFaqForm({ ...faqForm, sort_order: e.target.value })} /></div>
                  </>
                )}
              </div>
              <div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={() => setShowNew(false)}>Cancel</button><button type="submit" className="btn btn-primary">Save Draft</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
