export type AppRole =
  | 'super_admin'
  | 'crm_manager'
  | 'sales_business_development'
  | 'farm_audit_ops_coordinator'
  | 'content_editor'
  | 'publisher'
  | 'read_only_management';

export const ALL_ROLES: Array<{ value: AppRole; label: string; description: string }> = [
  { value: 'super_admin', label: 'Super Admin', description: 'User/role management, configuration, full CRM & CMS access' },
  { value: 'crm_manager', label: 'CRM Manager', description: 'CRM configuration, lead assignment, pipeline oversight, exports' },
  { value: 'sales_business_development', label: 'Sales / Business Dev', description: 'Permitted leads, contacts, farms, activities, opportunities, quotations' },
  { value: 'farm_audit_ops_coordinator', label: 'Farm Audit / Ops Coordinator', description: 'Audit scheduling, reports, and assigned project operations' },
  { value: 'content_editor', label: 'Content Editor', description: 'Create/edit CMS drafts and upload public media' },
  { value: 'publisher', label: 'Publisher', description: 'Review, publish, unpublish, and restore CMS content' },
  { value: 'read_only_management', label: 'Read-Only Management', description: 'Read permitted dashboards, CRM/CMS views, and reports' },
];

export const PERMISSIONS = {
  CRM_MODULE: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  CMS_MODULE: ['super_admin', 'content_editor', 'publisher', 'read_only_management'],
  LEADS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  LEADS_EDIT: ['super_admin', 'crm_manager', 'sales_business_development'],
  LEADS_ASSIGN: ['super_admin', 'crm_manager'],
  LEADS_MERGE: ['super_admin', 'crm_manager'],
  LEADS_EXPORT: ['super_admin', 'crm_manager', 'read_only_management'],
  CONTACTS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  CONTACTS_EDIT: ['super_admin', 'crm_manager', 'sales_business_development'],
  FARMS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  FARMS_EDIT: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator'],
  AUDITS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  AUDITS_EDIT: ['super_admin', 'crm_manager', 'farm_audit_ops_coordinator'],
  OPPS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'read_only_management'],
  OPPS_EDIT: ['super_admin', 'crm_manager', 'sales_business_development'],
  OPPS_CONVERT: ['super_admin', 'crm_manager'],
  QUOTATIONS_APPROVE: ['super_admin', 'crm_manager'],
  PROJECTS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  PROJECTS_EDIT: ['super_admin', 'crm_manager'],
  TASKS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  TASKS_EDIT: ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator'],
  TEAM_TASKS: ['super_admin', 'crm_manager', 'read_only_management'],
  REPORTS_VIEW: ['super_admin', 'crm_manager', 'sales_business_development', 'read_only_management'],
  CMS_EDIT: ['super_admin', 'content_editor', 'publisher'],
  CMS_PUBLISH: ['super_admin', 'publisher'],
  ADMIN_USERS: ['super_admin'],
  ADMIN_CONFIG: ['super_admin', 'crm_manager'],
  ADMIN_AUDIT_LOG: ['super_admin', 'crm_manager', 'read_only_management'],
  FULL_PHONE: ['super_admin', 'crm_manager', 'sales_business_development'],
} as const satisfies Record<string, readonly AppRole[]>;

export function hasRole(userRoles: AppRole[], allowed: readonly AppRole[]): boolean {
  return userRoles.some((r) => allowed.includes(r));
}

export function formatIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d) + ' IST'
  );
}

export function formatDateIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
  }).format(d);
}

export function maskPhoneDisplay(phone: string | null | undefined, roles: AppRole[]): string {
  if (!phone) return '—';
  if (hasRole(roles, PERMISSIONS.FULL_PHONE)) return phone;
  return phone.length <= 4 ? '****' : `${phone.slice(0, 3)}****${phone.slice(-3)}`;
}

export const LEAD_STATUSES = [
  'new',
  'attempting_contact',
  'contacted',
  'qualified',
  'nurture',
  'converted',
  'disqualified',
  'closed_lost',
] as const;

export const LEAD_TRANSITIONS: Record<string, string[]> = {
  new: ['attempting_contact', 'contacted', 'qualified', 'nurture', 'disqualified', 'closed_lost'],
  attempting_contact: ['contacted', 'qualified', 'nurture', 'disqualified', 'closed_lost'],
  contacted: ['qualified', 'nurture', 'disqualified', 'closed_lost'],
  qualified: ['converted', 'nurture', 'disqualified', 'closed_lost'],
  nurture: ['attempting_contact', 'contacted', 'qualified', 'disqualified', 'closed_lost'],
  converted: [],
  disqualified: ['nurture', 'attempting_contact'],
  closed_lost: ['nurture', 'attempting_contact'],
};

export const AUDIT_STATUSES = [
  'requested',
  'contact_pending',
  'scheduled',
  'in_progress',
  'report_pending',
  'completed',
  'cancelled',
] as const;

export const OPPORTUNITY_STAGES = [
  'discovery',
  'assessment',
  'proposal_preparation',
  'proposal_sent',
  'negotiation',
  'won',
  'lost',
] as const;
