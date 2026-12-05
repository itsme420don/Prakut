import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatDateIST, formatIST, hasRole, PERMISSIONS } from '../lib/permissions';
import { StaffSessionContext, writeAuditEvent } from '../lib/api';
import { AccessDenied, EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';

interface TaskRow {
  id: string;
  type: string;
  subject: string;
  description: string | null;
  assigned_to: string | null;
  task_status: string;
  due_at: string | null;
  completed_at: string | null;
  completed_by: string | null;
  outcome: string | null;
  delivery_confirmed: boolean;
  created_at: string;
}

interface ProjectRow {
  id: string;
  project_number: string;
  name: string;
  service_scope: string | null;
  status: string;
  start_date: string | null;
  owner_id: string | null;
  created_at: string;
}

export function TasksPage({
  staff,
  onToast,
}: {
  staff: StaffSessionContext;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const canView = hasRole(staff.roles, PERMISSIONS.TASKS_VIEW);
  const canEdit = hasRole(staff.roles, PERMISSIONS.TASKS_EDIT);
  const canSeeTeam = hasRole(staff.roles, PERMISSIONS.TEAM_TASKS);

  const [tab, setTab] = useState<'my' | 'team' | 'today' | 'overdue' | 'completed'>('my');
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ type: 'task', subject: '', description: '', due_at: '', delivery_confirmed: false });

  const loadTasks = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: err } = await supabase
        .from('activities')
        .select('*')
        .eq('organization_id', staff.organizationId)
        .order('due_at', { ascending: true, nullsFirst: false });
      if (err) throw err;
      setTasks((data || []) as TaskRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activities.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const handleComplete = async (t: TaskRow) => {
    if (!supabase) return;
    try {
      const nowIso = new Date().toISOString();
      const { error: err } = await supabase
        .from('activities')
        .update({ task_status: 'completed', completed_at: nowIso, completed_by: staff.userId })
        .eq('id', t.id);
      if (err) throw err;
      await writeAuditEvent(staff.organizationId, staff.userId, 'COMPLETE_ACTIVITY', 'activity', t.id, { completed_at: nowIso });
      onToast('Task marked completed.');
      loadTasks();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update task.', true);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    try {
      const { error: err } = await supabase.from('activities').insert({
        organization_id: staff.organizationId,
        type: form.type,
        subject: form.subject.trim(),
        description: form.description.trim() || null,
        assigned_to: staff.userId,
        due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
        task_status: 'open',
        delivery_confirmed: form.type === 'email' ? form.delivery_confirmed : false,
        created_by: staff.userId,
      });
      if (err) throw err;
      setShowCreate(false);
      setForm({ type: 'task', subject: '', description: '', due_at: '', delivery_confirmed: false });
      onToast('Activity created.');
      loadTasks();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create activity.', true);
    }
  };

  if (!canView) return <AccessDenied />;

  const now = new Date();
  const startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endDay = new Date(startDay);
  endDay.setUTCDate(endDay.getUTCDate() + 1);

  const filtered = tasks.filter((t) => {
    if (tab === 'my') return t.assigned_to === staff.userId && t.task_status === 'open';
    if (tab === 'team') return t.task_status === 'open';
    if (tab === 'today') return t.task_status === 'open' && t.due_at && new Date(t.due_at) >= startDay && new Date(t.due_at) < endDay;
    if (tab === 'overdue') return t.task_status === 'open' && t.due_at && new Date(t.due_at) < now;
    if (tab === 'completed') return t.task_status === 'completed';
    return true;
  });

  return (
    <div className="card">
      <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
        <div className="filter-row">
          <button type="button" className={`btn btn-sm ${tab === 'my' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('my')}>My Tasks</button>
          {canSeeTeam && (
            <button type="button" className={`btn btn-sm ${tab === 'team' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('team')}>Team Tasks</button>
          )}
          <button type="button" className={`btn btn-sm ${tab === 'today' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('today')}>Due Today</button>
          <button type="button" className={`btn btn-sm ${tab === 'overdue' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('overdue')}>Overdue</button>
          <button type="button" className={`btn btn-sm ${tab === 'completed' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('completed')}>Completed</button>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
            <Plus size={15} /> Log Activity / Task
          </button>
        )}
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTasks} />
      ) : filtered.length === 0 ? (
        <EmptyState title="No tasks in this view" description="All caught up in this filter." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Subject</th>
                <th>Due (IST)</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const isOverdue = t.task_status === 'open' && t.due_at && new Date(t.due_at) < now;
                return (
                  <tr key={t.id}>
                    <td className="mono">{t.type}</td>
                    <td>
                      <strong>{t.subject}</strong>
                      {t.description && <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{t.description}</div>}
                    </td>
                    <td style={{ color: isOverdue ? 'var(--danger)' : 'inherit' }}>
                      {formatIST(t.due_at)}
                      {isOverdue && <span className="badge badge-red" style={{ marginLeft: 6 }}>Overdue</span>}
                    </td>
                    <td><StatusBadge value={t.task_status} /></td>
                    <td>
                      {canEdit && t.task_status === 'open' && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleComplete(t)}>
                          <Check size={14} /> Complete
                        </button>
                      )}
                      {t.completed_at && <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>Done {formatIST(t.completed_at)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal-box">
            <div className="modal-head"><h3>Log Activity or Task</h3><button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCreate(false)}>✕</button></div>
            <form onSubmit={handleCreate}>
              <div className="modal-body form-grid">
                <div className="form-field">
                  <label>Type</label>
                  <select className="select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                    <option value="task">Task</option>
                    <option value="follow_up">Follow Up</option>
                    <option value="call">Call</option>
                    <option value="email">Email Record</option>
                    <option value="meeting">Meeting</option>
                    <option value="site_visit">Site Visit</option>
                    <option value="note">Note</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Due Date &amp; Time</label>
                  <input type="datetime-local" className="input" value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} />
                </div>
                <div className="form-field full"><label>Subject *</label><input className="input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
                <div className="form-field full"><label>Description</label><textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
                {form.type === 'email' && (
                  <div className="form-field full">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none' }}>
                      <input type="checkbox" checked={form.delivery_confirmed} onChange={(e) => setForm({ ...form, delivery_confirmed: e.target.checked })} />
                      External email provider delivery confirmed (leave unchecked for manual log only)
                    </label>
                  </div>
                )}
              </div>
              <div className="modal-foot"><button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectsPage({ staff, onToast }: { staff: StaffSessionContext; onToast: (m: string, err?: boolean) => void }) {
  const canView = hasRole(staff.roles, PERMISSIONS.PROJECTS_VIEW);
  const canEdit = hasRole(staff.roles, PERMISSIONS.PROJECTS_EDIT);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!supabase || !canView) return;
    setLoading(true);
    try {
      const { data, error: err } = await supabase.from('projects').select('*').eq('organization_id', staff.organizationId).order('created_at', { ascending: false });
      if (err) throw err;
      setProjects((data || []) as ProjectRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, [canView, staff.organizationId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!canView) return <AccessDenied />;

  return (
    <div className="card">
      <div className="card-header" style={{ padding: '0 0 14px', marginBottom: 14 }}>
        <h3>Client Engagements &amp; Farm Projects</h3>
      </div>
      {loading ? <LoadingState /> : error ? <ErrorBanner message={error} onRetry={load} /> : projects.length === 0 ? (
        <EmptyState title="No client projects yet" description="Convert a Won opportunity to create a linked client engagement/project." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>Project #</th><th>Name</th><th>Service Scope</th><th>Start Date</th><th>Status</th><th>Update</th></tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="mono" style={{ fontWeight: 600 }}>{p.project_number}</td>
                  <td><strong>{p.name}</strong></td>
                  <td>{p.service_scope || '—'}</td>
                  <td>{formatDateIST(p.start_date)}</td>
                  <td><StatusBadge value={p.status} /></td>
                  <td>
                    {canEdit && (
                      <select
                        className="select"
                        style={{ maxWidth: 150 }}
                        value={p.status}
                        onChange={async (e) => {
                          if (!supabase) return;
                          await supabase.from('projects').update({ status: e.target.value }).eq('id', p.id);
                          onToast(`Updated ${p.project_number}.`);
                          load();
                        }}
                      >
                        <option value="onboarding">onboarding</option>
                        <option value="active">active</option>
                        <option value="on_hold">on hold</option>
                        <option value="completed">completed</option>
                        <option value="cancelled">cancelled</option>
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ReportsPage({ staff }: { staff: StaffSessionContext }) {
  const canView = hasRole(staff.roles, PERMISSIONS.REPORTS_VIEW);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<{
    leadsBySource: Array<[string, number]>;
    oppsByStage: Array<[string, { count: number; value: number; weighted: number }]>;
    auditsByStatus: Array<[string, number]>;
    wonLostReasons: Array<[string, number]>;
    overdueCount: number;
  } | null>(null);

  useEffect(() => {
    if (!supabase || !canView) return;
    (async () => {
      setLoading(true);
      try {
        const [lRes, oRes, aRes, tRes] = await Promise.all([
          supabase.from('leads').select('source').eq('organization_id', staff.organizationId).is('archived_at', null),
          supabase.from('opportunities').select('stage, estimated_value, probability, loss_reason').eq('organization_id', staff.organizationId).is('archived_at', null),
          supabase.from('audit_requests').select('status').eq('organization_id', staff.organizationId).is('archived_at', null),
          supabase.from('activities').select('id').eq('organization_id', staff.organizationId).eq('task_status', 'open').lt('due_at', new Date().toISOString()),
        ]);
        const srcMap = new Map<string, number>();
        for (const r of lRes.data || []) srcMap.set(r.source, (srcMap.get(r.source) || 0) + 1);

        const oppMap = new Map<string, { count: number; value: number; weighted: number }>();
        const lossMap = new Map<string, number>();
        for (const o of oRes.data || []) {
          const val = Number(o.estimated_value || 0);
          const cur = oppMap.get(o.stage) || { count: 0, value: 0, weighted: 0 };
          cur.count += 1;
          cur.value += val;
          cur.weighted += (val * Number(o.probability || 0)) / 100;
          oppMap.set(o.stage, cur);
          if (o.stage === 'lost') {
            const lr = o.loss_reason || 'Unspecified';
            lossMap.set(lr, (lossMap.get(lr) || 0) + 1);
          }
        }

        const audMap = new Map<string, number>();
        for (const a of aRes.data || []) audMap.set(a.status, (audMap.get(a.status) || 0) + 1);

        setData({
          leadsBySource: Array.from(srcMap.entries()),
          oppsByStage: Array.from(oppMap.entries()),
          auditsByStatus: Array.from(audMap.entries()),
          wonLostReasons: Array.from(lossMap.entries()),
          overdueCount: (tRes.data || []).length,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load reports.');
      } finally {
        setLoading(false);
      }
    })();
  }, [canView, staff.organizationId]);

  if (!canView) return <AccessDenied />;
  if (loading) return <LoadingState label="Generating live reports..." />;
  if (error) return <ErrorBanner message={error} />;
  if (!data) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="alert alert-info">
        All figures derive exclusively from live RLS-scoped PostgreSQL queries. Weighted pipeline = sum(estimated_value × probability / 100). Open pipeline excludes terminal Lost opportunities.
      </div>
      <div className="grid-2">
        <div className="card">
          <h3>Leads by Source</h3>
          <div style={{ marginTop: 12 }}>
            {data.leadsBySource.length === 0 ? <p style={{ color: 'var(--muted)' }}>No data</p> : data.leadsBySource.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span>{k}</span><strong className="mono">{v}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Pipeline by Stage (Unweighted / Weighted)</h3>
          <div style={{ marginTop: 12 }}>
            {data.oppsByStage.length === 0 ? <p style={{ color: 'var(--muted)' }}>No data</p> : data.oppsByStage.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <StatusBadge value={k} />
                <span className="mono">{v.count} deals | INR {v.value.toLocaleString('en-IN')} (W: {Math.round(v.weighted).toLocaleString('en-IN')})</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Farm Audits by Status</h3>
          <div style={{ marginTop: 12 }}>
            {data.auditsByStatus.length === 0 ? <p style={{ color: 'var(--muted)' }}>No data</p> : data.auditsByStatus.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <StatusBadge value={k} /><strong className="mono">{v}</strong>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Overdue Activities &amp; Loss Reasons</h3>
          <p style={{ marginTop: 10 }}><strong>Overdue open tasks:</strong> <span className="mono">{data.overdueCount}</span></p>
          <div style={{ marginTop: 10 }}>
            {data.wonLostReasons.map(([r, c]) => (
              <div key={r} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                <span>{r}</span><strong className="mono">{c}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
