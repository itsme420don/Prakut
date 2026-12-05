import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { formatIST, hasRole, PERMISSIONS } from '../lib/permissions';
import { StaffSessionContext } from '../lib/api';
import { EmptyState, ErrorBanner, LoadingState, StatusBadge } from '../components/UiStates';
import { NavRoute } from '../components/Layout';

interface DashboardMetrics {
  leadsToday: number;
  leadsWeek: number;
  leadsMonth: number;
  leadsTotal: number;
  dueToday: number;
  overdue: number;
  openOppsCount: number;
  openOppsValue: number;
  wonCount: number;
  lostCount: number;
  byStatus: Array<[string, number]>;
  bySource: Array<[string, number]>;
  byService: Array<[string, number]>;
  byStage: Array<[string, { count: number; value: number }]>;
  lossReasons: Array<[string, number]>;
  upcomingAudits: Array<{ id: string; audit_number: string; service_type: string; appointment_at: string | null; status: string }>;
}

export function DashboardPage({
  staff,
  onNavigate,
}: {
  staff: StaffSessionContext;
  onNavigate: (r: NavRoute) => void;
}) {
  const canSeeCrm = hasRole(staff.roles, PERMISSIONS.CRM_MODULE);
  const canSeeCms = hasRole(staff.roles, PERMISSIONS.CMS_MODULE);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [serviceFilter, setServiceFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [cmsStats, setCmsStats] = useState<{ pages: number; publishedPages: number; services: number; faqs: number }>({
    pages: 0,
    publishedPages: 0,
    services: 0,
    faqs: 0,
  });

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError('');
    try {
      if (canSeeCrm) {
        let lq = supabase
          .from('leads')
          .select('id, status, source, service_interest, created_at')
          .eq('organization_id', staff.organizationId)
          .is('archived_at', null);

        if (fromDate) lq = lq.gte('created_at', new Date(fromDate).toISOString());
        if (toDate) lq = lq.lte('created_at', new Date(toDate + 'T23:59:59Z').toISOString());
        if (serviceFilter !== 'All') lq = lq.eq('service_interest', serviceFilter);
        if (sourceFilter !== 'All') lq = lq.eq('source', sourceFilter);
        if (statusFilter !== 'All') lq = lq.eq('status', statusFilter);

        const [leadsRes, tasksRes, auditsRes, oppsRes] = await Promise.all([
          lq,
          supabase
            .from('activities')
            .select('id, due_at, task_status')
            .eq('organization_id', staff.organizationId)
            .eq('task_status', 'open')
            .not('due_at', 'is', null),
          supabase
            .from('audit_requests')
            .select('id, audit_number, service_type, appointment_at, status')
            .eq('organization_id', staff.organizationId)
            .in('status', ['requested', 'contact_pending', 'scheduled', 'in_progress'])
            .order('appointment_at', { ascending: true, nullsFirst: false })
            .limit(8),
          supabase
            .from('opportunities')
            .select('id, stage, estimated_value, loss_reason')
            .eq('organization_id', staff.organizationId)
            .is('archived_at', null),
        ]);

        if (leadsRes.error) throw leadsRes.error;

        const now = new Date();
        const startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const endDay = new Date(startDay);
        endDay.setUTCDate(endDay.getUTCDate() + 1);
        const startWeek = new Date(startDay);
        startWeek.setUTCDate(startWeek.getUTCDate() - startWeek.getUTCDay());
        const startMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

        const statusMap = new Map<string, number>();
        const sourceMap = new Map<string, number>();
        const serviceMap = new Map<string, number>();
        let today = 0;
        let week = 0;
        let month = 0;

        for (const l of leadsRes.data || []) {
          const dt = new Date(l.created_at);
          if (dt >= startDay) today++;
          if (dt >= startWeek) week++;
          if (dt >= startMonth) month++;
          statusMap.set(l.status, (statusMap.get(l.status) || 0) + 1);
          sourceMap.set(l.source, (sourceMap.get(l.source) || 0) + 1);
          const svc = l.service_interest || 'Unspecified';
          serviceMap.set(svc, (serviceMap.get(svc) || 0) + 1);
        }

        let dueToday = 0;
        let overdue = 0;
        for (const t of tasksRes.data || []) {
          const due = new Date(t.due_at);
          if (due < now) overdue++;
          if (due >= startDay && due < endDay) dueToday++;
        }

        const stageMap = new Map<string, { count: number; value: number }>();
        const lossMap = new Map<string, number>();
        let openOppsCount = 0;
        let openOppsValue = 0;
        let wonCount = 0;
        let lostCount = 0;

        for (const o of oppsRes.data || []) {
          const val = Number(o.estimated_value || 0);
          const curr = stageMap.get(o.stage) || { count: 0, value: 0 };
          curr.count += 1;
          curr.value += val;
          stageMap.set(o.stage, curr);

          if (o.stage === 'won') wonCount++;
          else if (o.stage === 'lost') {
            lostCount++;
            const r = o.loss_reason || 'Unspecified';
            lossMap.set(r, (lossMap.get(r) || 0) + 1);
          } else {
            openOppsCount++;
            openOppsValue += val;
          }
        }

        setMetrics({
          leadsToday: today,
          leadsWeek: week,
          leadsMonth: month,
          leadsTotal: (leadsRes.data || []).length,
          dueToday,
          overdue,
          openOppsCount,
          openOppsValue,
          wonCount,
          lostCount,
          byStatus: Array.from(statusMap.entries()),
          bySource: Array.from(sourceMap.entries()),
          byService: Array.from(serviceMap.entries()),
          byStage: Array.from(stageMap.entries()),
          lossReasons: Array.from(lossMap.entries()),
          upcomingAudits: auditsRes.data || [],
        });
      }

      if (canSeeCms) {
        const [pRes, sRes, fRes] = await Promise.all([
          supabase.from('cms_pages').select('id, status').eq('organization_id', staff.organizationId),
          supabase.from('cms_services').select('id').eq('organization_id', staff.organizationId),
          supabase.from('cms_faqs').select('id').eq('organization_id', staff.organizationId),
        ]);
        const pages = pRes.data || [];
        setCmsStats({
          pages: pages.length,
          publishedPages: pages.filter((p) => p.status === 'published').length,
          services: (sRes.data || []).length,
          faqs: (fRes.data || []).length,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [canSeeCrm, canSeeCms, fromDate, toDate, serviceFilter, sourceFilter, statusFilter, staff.organizationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) return <LoadingState label="Computing live database metrics..." />;
  if (error) return <ErrorBanner message={error} onRetry={loadData} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {canSeeCrm && (
        <>
          <div className="card">
            <div className="filter-row">
              <div className="form-field">
                <label htmlFor="dash-from">From</label>
                <input id="dash-from" type="date" className="input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="dash-to">To</label>
                <input id="dash-to" type="date" className="input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
              <div className="form-field">
                <label htmlFor="dash-service">Service</label>
                <select id="dash-service" className="select" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
                  <option value="All">All Services</option>
                  <option value="Farm Health Audit">Farm Health Audit</option>
                  <option value="Farm Management">Farm Management</option>
                  <option value="Farm Development">Farm Development</option>
                  <option value="Revenue Growth">Revenue Growth</option>
                  <option value="Farm Due Diligence">Farm Due Diligence</option>
                  <option value="Prakut One">Prakut One</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="dash-source">Source</label>
                <select id="dash-source" className="select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                  <option value="All">All Sources</option>
                  <option value="website">Website</option>
                  <option value="referral">Referral</option>
                  <option value="manual">Manual</option>
                </select>
              </div>
              <div className="form-field">
                <label htmlFor="dash-status">Lead Status</label>
                <select id="dash-status" className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="All">All Statuses</option>
                  <option value="new">New</option>
                  <option value="attempting_contact">Attempting Contact</option>
                  <option value="contacted">Contacted</option>
                  <option value="qualified">Qualified</option>
                  <option value="nurture">Nurture</option>
                  <option value="converted">Converted</option>
                  <option value="disqualified">Disqualified</option>
                  <option value="closed_lost">Closed Lost</option>
                </select>
              </div>
              <button type="button" className="btn btn-secondary" style={{ alignSelf: 'flex-end' }} onClick={loadData}>
                Refresh
              </button>
            </div>
          </div>

          {metrics && (
            <>
              <div className="kpi-grid">
                <div className="card" onClick={() => onNavigate('leads')} style={{ cursor: 'pointer' }}>
                  <div className="kpi-label">New Leads (Today / Wk / Mo)</div>
                  <div className="kpi-value">
                    {metrics.leadsToday} / {metrics.leadsWeek} / {metrics.leadsMonth}
                  </div>
                  <div className="kpi-sub">Total permitted in filter: {metrics.leadsTotal} (UTC period)</div>
                </div>

                <div className="card" onClick={() => onNavigate('tasks')} style={{ cursor: 'pointer' }}>
                  <div className="kpi-label">Follow-Ups Due / Overdue</div>
                  <div className="kpi-value">
                    {metrics.dueToday} / <span style={{ color: metrics.overdue > 0 ? 'var(--danger)' : 'inherit' }}>{metrics.overdue}</span>
                  </div>
                  <div className="kpi-sub">Open tasks with due_at &lt; now() counted as overdue</div>
                </div>

                <div className="card" onClick={() => onNavigate('opportunities')} style={{ cursor: 'pointer' }}>
                  <div className="kpi-label">Open Pipeline (Unweighted)</div>
                  <div className="kpi-value">INR {metrics.openOppsValue.toLocaleString('en-IN')}</div>
                  <div className="kpi-sub">{metrics.openOppsCount} open opportunities (excludes Won/Lost)</div>
                </div>

                <div className="card" onClick={() => onNavigate('opportunities')} style={{ cursor: 'pointer' }}>
                  <div className="kpi-label">Outcomes (Won / Lost)</div>
                  <div className="kpi-value">
                    {metrics.wonCount} / {metrics.lostCount}
                  </div>
                  <div className="kpi-sub">Terminal opportunity outcomes</div>
                </div>
              </div>

              <div className="grid-2">
                <div className="card card-flush">
                  <div className="card-header">
                    <h3>Leads Breakdown</h3>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('leads')}>
                      Open Leads
                    </button>
                  </div>
                  <div style={{ padding: 16 }}>
                    {metrics.leadsTotal === 0 ? (
                      <EmptyState title="No leads recorded yet" description="Website enquiries and staff-created leads will appear here automatically." />
                    ) : (
                      <div className="grid-3">
                        <div>
                          <div className="kpi-label">By Status</div>
                          {metrics.byStatus.map(([k, v]) => (
                            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}>
                              <StatusBadge value={k} /> <strong className="mono">{v}</strong>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="kpi-label">By Service</div>
                          {metrics.byService.map(([k, v]) => (
                            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: '0.84rem' }}>
                              <span>{k}</span> <strong className="mono">{v}</strong>
                            </div>
                          ))}
                        </div>
                        <div>
                          <div className="kpi-label">By Source</div>
                          {metrics.bySource.map(([k, v]) => (
                            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: '0.84rem' }}>
                              <span>{k}</span> <strong className="mono">{v}</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="card card-flush">
                  <div className="card-header">
                    <h3>Upcoming Farm Audits</h3>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('audits')}>
                      Open Audits
                    </button>
                  </div>
                  <div style={{ padding: 16 }}>
                    {metrics.upcomingAudits.length === 0 ? (
                      <EmptyState title="No upcoming farm audits" description="Audit requests submitted via the website or created by staff will appear here." />
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {metrics.upcomingAudits.map((a) => (
                          <div key={a.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                            <div>
                              <div className="mono" style={{ fontWeight: 600, fontSize: '0.84rem' }}>{a.audit_number}</div>
                              <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                                {a.service_type} — {formatIST(a.appointment_at)}
                              </div>
                            </div>
                            <StatusBadge value={a.status} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {canSeeCms && (
        <div className="card">
          <div className="card-header" style={{ padding: '0 0 12px', marginBottom: 14 }}>
            <h3>CMS Publishing Overview</h3>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('cms-pages')}>
              Open CMS Pages
            </button>
          </div>
          <div className="kpi-grid" style={{ marginBottom: 0 }}>
            <div>
              <div className="kpi-label">Managed Pages</div>
              <div className="kpi-value">{cmsStats.pages}</div>
              <div className="kpi-sub">{cmsStats.publishedPages} currently published</div>
            </div>
            <div>
              <div className="kpi-label">Services Catalogue</div>
              <div className="kpi-value">{cmsStats.services}</div>
            </div>
            <div>
              <div className="kpi-label">FAQ Entries</div>
              <div className="kpi-value">{cmsStats.faqs}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
