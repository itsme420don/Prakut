import { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { hasRole, PERMISSIONS } from './lib/permissions';
import { loadStaffSessionContext, StaffSessionContext } from './lib/api';
import { Layout, ModuleMode, NavRoute } from './components/Layout';
import { AccessDenied, LoadingState } from './components/UiStates';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeadsPage } from './pages/LeadsPage';
import { ContactsFarmsPage } from './pages/ContactsFarmsPage';
import { AuditsPage } from './pages/AuditsPage';
import { OpportunitiesPage } from './pages/OpportunitiesPage';
import { ProjectsPage, ReportsPage, TasksPage } from './pages/TasksProjectsReportsPage';
import { CmsPagesPage } from './pages/CmsPagesPage';
import { CmsCatalogPage } from './pages/CmsCatalogPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';

export function App() {
  const [checkingSession, setCheckingSession] = useState(true);
  const [staff, setStaff] = useState<StaffSessionContext | null>(null);
  const [authDeniedMsg, setAuthDeniedMsg] = useState('');

  const [route, setRoute] = useState<NavRoute>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('module') === 'cms') return 'cms-pages';
    return 'dashboard';
  });
  const [moduleMode, setModuleMode] = useState<ModuleMode>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('module') === 'cms') return 'cms';
    if (params.get('module') === 'crm') return 'crm';
    return 'all';
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [overdueCount, setOverdueCount] = useState(0);
  const [toasts, setToasts] = useState<Array<{ id: string; text: string; isError: boolean }>>([]);

  const addToast = useCallback((text: string, isError = false) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, text, isError }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!supabase) {
      setCheckingSession(false);
      return;
    }
    setCheckingSession(true);
    setAuthDeniedMsg('');
    try {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) {
        setStaff(null);
        return;
      }
      const ctx = await loadStaffSessionContext(user.id);
      if (!ctx) {
        setStaff(null);
        setAuthDeniedMsg('Your account is signed in but does not have an active Prakut staff role or organization membership.');
        return;
      }
      setStaff(ctx);

      if (hasRole(ctx.roles, PERMISSIONS.TASKS_VIEW)) {
        const { count } = await supabase
          .from('activities')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', ctx.organizationId)
          .eq('task_status', 'open')
          .lt('due_at', new Date().toISOString());
        setOverdueCount(count ?? 0);
      }
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      refreshSession();
    });
    return () => sub.subscription.unsubscribe();
  }, [refreshSession]);

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setStaff(null);
  };

  if (checkingSession) {
    return (
      <div className="auth-bg">
        <div className="auth-card">
          <LoadingState label="Verifying staff session..." />
        </div>
      </div>
    );
  }

  if (!staff) {
    return (
      <div>
        {authDeniedMsg && (
          <div style={{ position: 'fixed', top: 14, left: 14, right: 14, zIndex: 50, maxWidth: 520, margin: '0 auto' }}>
            <div className="alert alert-error">
              <div style={{ flex: 1 }}>{authDeniedMsg}</div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOut}>Sign Out</button>
            </div>
          </div>
        )}
        <AuthPage onSuccess={refreshSession} />
      </div>
    );
  }

  const renderPage = () => {
    switch (route) {
      case 'dashboard':
        return <DashboardPage staff={staff} onNavigate={setRoute} />;
      case 'leads':
        return <LeadsPage staff={staff} globalSearch={globalSearch} onToast={addToast} />;
      case 'contacts':
        return <ContactsFarmsPage mode="contacts" staff={staff} globalSearch={globalSearch} onToast={addToast} />;
      case 'farms':
        return <ContactsFarmsPage mode="farms" staff={staff} globalSearch={globalSearch} onToast={addToast} />;
      case 'audits':
        return <AuditsPage staff={staff} onToast={addToast} />;
      case 'opportunities':
        return <OpportunitiesPage mode="opportunities" staff={staff} onToast={addToast} />;
      case 'quotations':
        return <OpportunitiesPage mode="quotations" staff={staff} onToast={addToast} />;
      case 'tasks':
        return <TasksPage staff={staff} onToast={addToast} />;
      case 'projects':
        return <ProjectsPage staff={staff} onToast={addToast} />;
      case 'reports':
        return <ReportsPage staff={staff} />;
      case 'cms-pages':
        return <CmsPagesPage mode="pages" staff={staff} onToast={addToast} />;
      case 'cms-revisions':
        return <CmsPagesPage mode="revisions" staff={staff} onToast={addToast} />;
      case 'cms-services':
        return <CmsCatalogPage mode="services" staff={staff} onToast={addToast} />;
      case 'cms-faqs':
        return <CmsCatalogPage mode="faqs" staff={staff} onToast={addToast} />;
      case 'cms-media':
        return <CmsCatalogPage mode="media" staff={staff} onToast={addToast} />;
      case 'admin-users':
        return <AdminSettingsPage mode="users" staff={staff} onToast={addToast} />;
      case 'admin-config':
        return <AdminSettingsPage mode="config" staff={staff} onToast={addToast} />;
      case 'admin-logs':
        return <AdminSettingsPage mode="logs" staff={staff} onToast={addToast} />;
      default:
        return <AccessDenied />;
    }
  };

  return (
    <Layout
      staff={staff}
      activeRoute={route}
      onNavigate={setRoute}
      moduleMode={moduleMode}
      onModuleModeChange={setModuleMode}
      globalSearch={globalSearch}
      onGlobalSearchChange={(q) => {
        setGlobalSearch(q);
        if (q.trim() && route === 'dashboard' && hasRole(staff.roles, PERMISSIONS.LEADS_VIEW)) {
          setRoute('leads');
        }
      }}
      overdueCount={overdueCount}
      onSignOut={handleSignOut}
    >
      {renderPage()}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.isError ? 'error' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </Layout>
  );
}

export default App;
