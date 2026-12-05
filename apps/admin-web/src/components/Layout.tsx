import React, { useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Contact,
  Sprout,
  ClipboardCheck,
  Briefcase,
  FileText,
  CheckSquare,
  FolderKanban,
  BarChart3,
  FileEdit,
  Wrench,
  HelpCircle,
  Image,
  History,
  UserCog,
  Settings,
  ShieldAlert,
  Menu,
  X,
  LogOut,
  Search,
  Bell,
  ExternalLink,
} from 'lucide-react';
import { AppRole, hasRole, PERMISSIONS } from '../lib/permissions';
import { StaffSessionContext } from '../lib/api';
import { PUBLIC_SITE_URL } from '../lib/supabase';

export type NavRoute =
  | 'dashboard'
  | 'leads'
  | 'contacts'
  | 'farms'
  | 'audits'
  | 'opportunities'
  | 'quotations'
  | 'tasks'
  | 'projects'
  | 'reports'
  | 'cms-pages'
  | 'cms-services'
  | 'cms-faqs'
  | 'cms-media'
  | 'cms-revisions'
  | 'admin-users'
  | 'admin-config'
  | 'admin-logs';

export type ModuleMode = 'all' | 'crm' | 'cms';

interface NavItem {
  id: NavRoute;
  label: string;
  section: 'overview' | 'crm' | 'cms' | 'admin';
  icon: React.ReactNode;
  allowed: readonly AppRole[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', section: 'overview', icon: <LayoutDashboard size={17} />, allowed: [...PERMISSIONS.CRM_MODULE, ...PERMISSIONS.CMS_MODULE] },
  { id: 'leads', label: 'Leads', section: 'crm', icon: <Users size={17} />, allowed: PERMISSIONS.LEADS_VIEW },
  { id: 'contacts', label: 'Contacts', section: 'crm', icon: <Contact size={17} />, allowed: PERMISSIONS.CONTACTS_VIEW },
  { id: 'farms', label: 'Farms', section: 'crm', icon: <Sprout size={17} />, allowed: PERMISSIONS.FARMS_VIEW },
  { id: 'audits', label: 'Farm Audits', section: 'crm', icon: <ClipboardCheck size={17} />, allowed: PERMISSIONS.AUDITS_VIEW },
  { id: 'opportunities', label: 'Opportunities', section: 'crm', icon: <Briefcase size={17} />, allowed: PERMISSIONS.OPPS_VIEW },
  { id: 'quotations', label: 'Quotations / Proposals', section: 'crm', icon: <FileText size={17} />, allowed: PERMISSIONS.OPPS_VIEW },
  { id: 'tasks', label: 'Tasks & Activities', section: 'crm', icon: <CheckSquare size={17} />, allowed: PERMISSIONS.TASKS_VIEW },
  { id: 'projects', label: 'Clients / Projects', section: 'crm', icon: <FolderKanban size={17} />, allowed: PERMISSIONS.PROJECTS_VIEW },
  { id: 'reports', label: 'Reports', section: 'crm', icon: <BarChart3 size={17} />, allowed: PERMISSIONS.REPORTS_VIEW },
  { id: 'cms-pages', label: 'Pages', section: 'cms', icon: <FileEdit size={17} />, allowed: PERMISSIONS.CMS_MODULE },
  { id: 'cms-services', label: 'Services', section: 'cms', icon: <Wrench size={17} />, allowed: PERMISSIONS.CMS_MODULE },
  { id: 'cms-faqs', label: 'FAQs', section: 'cms', icon: <HelpCircle size={17} />, allowed: PERMISSIONS.CMS_MODULE },
  { id: 'cms-media', label: 'Media Library', section: 'cms', icon: <Image size={17} />, allowed: PERMISSIONS.CMS_MODULE },
  { id: 'cms-revisions', label: 'Revisions / Publishing', section: 'cms', icon: <History size={17} />, allowed: PERMISSIONS.CMS_MODULE },
  { id: 'admin-users', label: 'Users & Roles', section: 'admin', icon: <UserCog size={17} />, allowed: PERMISSIONS.ADMIN_USERS },
  { id: 'admin-config', label: 'Configuration', section: 'admin', icon: <Settings size={17} />, allowed: PERMISSIONS.ADMIN_CONFIG },
  { id: 'admin-logs', label: 'Audit Log', section: 'admin', icon: <ShieldAlert size={17} />, allowed: PERMISSIONS.ADMIN_AUDIT_LOG },
];

export function Layout({
  staff,
  activeRoute,
  onNavigate,
  moduleMode,
  onModuleModeChange,
  globalSearch,
  onGlobalSearchChange,
  overdueCount,
  onSignOut,
  children,
}: {
  staff: StaffSessionContext;
  activeRoute: NavRoute;
  onNavigate: (r: NavRoute) => void;
  moduleMode: ModuleMode;
  onModuleModeChange: (m: ModuleMode) => void;
  globalSearch: string;
  onGlobalSearchChange: (q: string) => void;
  overdueCount: number;
  onSignOut: () => void;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (!hasRole(staff.roles, item.allowed)) return false;
    if (moduleMode === 'crm' && item.section === 'cms') return false;
    if (moduleMode === 'cms' && item.section === 'crm') return false;
    return true;
  });

  const currentItem = NAV_ITEMS.find((i) => i.id === activeRoute);
  const canCrm = hasRole(staff.roles, PERMISSIONS.CRM_MODULE);
  const canCms = hasRole(staff.roles, PERMISSIONS.CMS_MODULE);

  const renderSection = (sec: NavItem['section'], title: string) => {
    const items = visibleItems.filter((i) => i.section === sec);
    if (items.length === 0) return null;
    return (
      <div key={sec}>
        <div className="nav-section-label">{title}</div>
        <ul className="nav-list">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`nav-item-btn ${activeRoute === item.id ? 'active' : ''}`}
                onClick={() => {
                  onNavigate(item.id);
                  setSidebarOpen(false);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className="admin-shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Primary Sidebar Navigation">
        <div className="brand-row">
          <div className="brand-mark" aria-hidden="true">
            <Sprout size={22} />
          </div>
          <div>
            <h2>Prakut</h2>
            <small>Cultivating Value</small>
          </div>
          <button
            type="button"
            className="mobile-menu-btn"
            style={{ marginLeft: 'auto', background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        {(canCrm || canCms) && (
          <div className="module-switcher" role="group" aria-label="Module switcher">
            <button
              type="button"
              className={`module-btn ${moduleMode === 'all' ? 'active' : ''}`}
              onClick={() => onModuleModeChange('all')}
            >
              All
            </button>
            {canCrm && (
              <button
                type="button"
                className={`module-btn ${moduleMode === 'crm' ? 'active' : ''}`}
                onClick={() => onModuleModeChange('crm')}
              >
                CRM
              </button>
            )}
            {canCms && (
              <button
                type="button"
                className={`module-btn ${moduleMode === 'cms' ? 'active' : ''}`}
                onClick={() => onModuleModeChange('cms')}
              >
                CMS
              </button>
            )}
          </div>
        )}

        <nav style={{ flex: 1 }}>
          {renderSection('overview', 'Overview')}
          {renderSection('crm', 'CRM Operations')}
          {renderSection('cms', 'CMS Studio')}
          {renderSection('admin', 'Administration')}
        </nav>

        <div className="sidebar-footer">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {staff.profile.display_name}
            </div>
            <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--sage)' }}>
              {staff.roles.join(', ')}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.2)', color: '#fff' }}
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu size={20} />
            </button>
            <div>
              <div className="breadcrumb">
                Prakut Admin / {currentItem?.section.toUpperCase()} / {currentItem?.label}
              </div>
              <h1 style={{ fontSize: '1.35rem' }}>{currentItem?.label || 'Dashboard'}</h1>
            </div>
          </div>

          <div className="topbar-right">
            {canCrm && (
              <div style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
                <input
                  type="search"
                  className="input"
                  style={{ paddingLeft: 32, width: 210 }}
                  placeholder="Quick search..."
                  aria-label="Global permitted search"
                  value={globalSearch}
                  onChange={(e) => onGlobalSearchChange(e.target.value)}
                />
              </div>
            )}

            {hasRole(staff.roles, PERMISSIONS.TASKS_VIEW) && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onNavigate('tasks')}
                title="Tasks & Follow-ups"
              >
                <Bell size={15} />
                <span className="mono">{overdueCount > 0 ? `${overdueCount} overdue` : 'Tasks'}</span>
              </button>
            )}

            <a
              href={PUBLIC_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-sm"
            >
              <ExternalLink size={14} /> Public Site
            </a>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
