// Pure authorization matrix, CSV export sanitizer, and transition helpers for admin-api.

import { maskPhone } from './validation.ts';

export type StaffRole =
  | 'super_admin'
  | 'crm_manager'
  | 'sales_business_development'
  | 'farm_audit_ops_coordinator'
  | 'content_editor'
  | 'publisher'
  | 'read_only_management';

export interface StaffIdentity {
  userId: string;
  organizationId: string;
  roles: StaffRole[];
  salesScope: 'assigned' | 'organization';
}

export const PERMISSION_MATRIX: Record<string, StaffRole[]> = {
  'crm.dashboard.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.leads.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.leads.write': ['super_admin', 'crm_manager', 'sales_business_development'],
  'crm.leads.assign': ['super_admin', 'crm_manager'],
  'crm.leads.merge': ['super_admin', 'crm_manager'],
  'crm.leads.export': ['super_admin', 'crm_manager', 'read_only_management'],
  'crm.contacts.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.contacts.write': ['super_admin', 'crm_manager', 'sales_business_development'],
  'crm.farms.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.farms.write': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator'],
  'crm.audits.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.audits.write': ['super_admin', 'crm_manager', 'farm_audit_ops_coordinator'],
  'crm.opportunities.read': ['super_admin', 'crm_manager', 'sales_business_development', 'read_only_management'],
  'crm.opportunities.write': ['super_admin', 'crm_manager', 'sales_business_development'],
  'crm.opportunities.convert': ['super_admin', 'crm_manager'],
  'crm.quotations.read': ['super_admin', 'crm_manager', 'sales_business_development', 'read_only_management'],
  'crm.quotations.write': ['super_admin', 'crm_manager', 'sales_business_development'],
  'crm.quotations.approve': ['super_admin', 'crm_manager'],
  'crm.projects.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.projects.write': ['super_admin', 'crm_manager'],
  'crm.tasks.read': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator', 'read_only_management'],
  'crm.tasks.write': ['super_admin', 'crm_manager', 'sales_business_development', 'farm_audit_ops_coordinator'],
  'crm.reports.read': ['super_admin', 'crm_manager', 'read_only_management', 'sales_business_development'],
  'cms.read': ['super_admin', 'content_editor', 'publisher', 'read_only_management'],
  'cms.edit': ['super_admin', 'content_editor', 'publisher'],
  'cms.publish': ['super_admin', 'publisher'],
  'cms.slug_redirect': ['super_admin', 'publisher'],
  'admin.users.manage': ['super_admin'],
  'admin.settings.manage': ['super_admin', 'crm_manager'],
  'admin.audit_logs.read': ['super_admin', 'crm_manager', 'read_only_management'],
};

export function hasPermission(roles: StaffRole[], permission: keyof typeof PERMISSION_MATRIX): boolean {
  const allowed = PERMISSION_MATRIX[permission];
  if (!allowed) return false;
  return roles.some((r) => allowed.includes(r));
}

export function canSeeFullPhone(roles: StaffRole[]): boolean {
  return roles.some((r) => ['super_admin', 'crm_manager', 'sales_business_development'].includes(r));
}

export function formatCsvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  // Neutralize CSV spreadsheet formula injection (=, +, -, @, tab, CR)
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export interface LeadExportRow {
  lead_number: string;
  full_name_snapshot: string | null;
  phone_snapshot: string | null;
  email_snapshot: string | null;
  source: string;
  source_page: string | null;
  service_interest: string | null;
  farm_location_snapshot: string | null;
  farm_size_snapshot: string | null;
  current_crop_snapshot: string | null;
  status: string;
  priority: string;
  created_at: string;
}

export function buildLeadsCsv(rows: LeadExportRow[], roles: StaffRole[]): string {
  const includeFullContact = canSeeFullPhone(roles);
  const headers = includeFullContact
    ? ['Lead #', 'Name', 'Phone', 'Email', 'Source', 'Source Page', 'Service', 'Location', 'Farm Size', 'Crops', 'Status', 'Priority', 'Created At (UTC)']
    : ['Lead #', 'Name', 'Phone (Masked)', 'Source', 'Source Page', 'Service', 'Location', 'Farm Size', 'Crops', 'Status', 'Priority', 'Created At (UTC)'];

  const lines = [headers.map(formatCsvCell).join(',')];

  for (const r of rows) {
    const line = includeFullContact
      ? [
          r.lead_number,
          r.full_name_snapshot ?? '',
          r.phone_snapshot ?? '',
          r.email_snapshot ?? '',
          r.source,
          r.source_page ?? '',
          r.service_interest ?? '',
          r.farm_location_snapshot ?? '',
          r.farm_size_snapshot ?? '',
          r.current_crop_snapshot ?? '',
          r.status,
          r.priority,
          r.created_at,
        ]
      : [
          r.lead_number,
          r.full_name_snapshot ?? '',
          maskPhone(r.phone_snapshot) ?? '',
          r.source,
          r.source_page ?? '',
          r.service_interest ?? '',
          r.farm_location_snapshot ?? '',
          r.farm_size_snapshot ?? '',
          r.current_crop_snapshot ?? '',
          r.status,
          r.priority,
          r.created_at,
        ];
    lines.push(line.map(formatCsvCell).join(','));
  }

  return lines.join('\r\n');
}
