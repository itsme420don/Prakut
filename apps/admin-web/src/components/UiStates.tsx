import React, { useEffect } from 'react';
import { AlertTriangle, Loader2, Lock, Inbox } from 'lucide-react';

export function LoadingState({ label = 'Loading records...' }: { label?: string }) {
  return (
    <div className="empty-state" role="status" aria-live="polite">
      <Loader2 size={28} style={{ animation: 'spin 1s linear infinite', margin: '0 auto 10px' }} />
      <p>{label}</p>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <Inbox size={32} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
      <h3 style={{ fontSize: '1.08rem', marginBottom: 6 }}>{title}</h3>
      <p style={{ maxWidth: 420, margin: '0 auto 14px', fontSize: '0.88rem' }}>{description}</p>
      {action}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="alert alert-error" role="alert">
      <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1 }}>{message}</div>
      {onRetry && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function AccessDenied({ message = 'You do not have permission to view this section.' }: { message?: string }) {
  return (
    <div className="card empty-state">
      <Lock size={32} style={{ margin: '0 auto 10px', color: 'var(--soil)' }} />
      <h3 style={{ marginBottom: 6 }}>Access Restricted</h3>
      <p style={{ fontSize: '0.9rem' }}>{message}</p>
    </div>
  );
}

export function StatusBadge({ value }: { value: string | null | undefined }) {
  const v = (value || 'unknown').toLowerCase();
  let cls = 'badge-gray';
  if (['new', 'requested', 'draft', 'onboarding'].includes(v)) cls = 'badge-blue';
  else if (['qualified', 'won', 'completed', 'published', 'approved', 'accepted', 'active', 'delivered'].includes(v)) cls = 'badge-green';
  else if (['contacted', 'attempting_contact', 'scheduled', 'in_progress', 'in_review', 'sent', 'proposal_sent', 'negotiation', 'report_pending'].includes(v)) cls = 'badge-amber';
  else if (['disqualified', 'closed_lost', 'lost', 'cancelled', 'rejected', 'expired'].includes(v)) cls = 'badge-red';
  else if (['nurture', 'converted'].includes(v)) cls = 'badge-soil';
  return <span className={`badge ${cls}`}>{v.replace(/_/g, ' ')}</span>;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  requireReason = false,
  reasonLabel = 'Reason',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = React.useState('');
  const [err, setErr] = React.useState('');

  useEffect(() => {
    if (open) {
      setReason('');
      setErr('');
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <div className="modal-box" style={{ maxWidth: 460 }}>
        <div className="modal-head">
          <h3 id="confirm-title">{title}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} aria-label="Close dialog">
            ✕
          </button>
        </div>
        <div className="modal-body">
          <p style={{ marginBottom: requireReason ? 14 : 0 }}>{message}</p>
          {requireReason && (
            <div className="form-field">
              <label htmlFor="confirm-reason">{reasonLabel} *</label>
              <textarea
                id="confirm-reason"
                className="textarea"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setErr('');
                }}
                placeholder="Enter required reason for audit log..."
              />
              {err && <span className="field-error">{err}</span>}
            </div>
          )}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => {
              if (requireReason && !reason.trim()) {
                setErr(`${reasonLabel} is required.`);
                return;
              }
              onConfirm(reason.trim());
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function useUnsavedChangesWarning(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);
}
