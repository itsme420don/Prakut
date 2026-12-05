import React, { useState } from 'react';
import { Sprout, Lock, Mail } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export function AuthPage({ onSuccess }: { onSuccess: () => void }) {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const { error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (authErr) throw authErr;
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: window.location.origin + window.location.pathname,
      });
      if (resetErr) throw resetErr;
      setInfo('If your staff account exists, a password recovery link has been sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request password recovery.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-bg">
      <div className="auth-card">
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div className="brand-mark" style={{ width: 52, height: 52, margin: '0 auto 12px' }}>
            <Sprout size={26} />
          </div>
          <h1 style={{ fontSize: '1.6rem', marginBottom: 4 }}>Prakut Admin</h1>
          <p className="mono" style={{ fontSize: '0.74rem', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Invite-Only Staff CRM &amp; CMS Portal
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="alert alert-warn" role="alert">
            Supabase environment variables (<code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>) are not configured for this build. See <code>.env.example</code>.
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {info && (
          <div className="alert alert-info" role="status">
            {info}
          </div>
        )}

        {mode === 'login' ? (
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-field">
              <label htmlFor="auth-email">Staff Email</label>
              <input
                id="auth-email"
                type="email"
                className="input"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@prakut.com"
              />
            </div>

            <div className="form-field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                className="input"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading || !isSupabaseConfigured}>
              <Lock size={16} />
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setError('');
                setInfo('');
                setMode('forgot');
              }}
            >
              Forgot / Set Password
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="form-field">
              <label htmlFor="reset-email">Staff Email</label>
              <input
                id="reset-email"
                type="email"
                className="input"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@prakut.com"
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={loading || !isSupabaseConfigured}>
              <Mail size={16} />
              <span>{loading ? 'Sending...' : 'Send Recovery Link'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setError('');
                setInfo('');
                setMode('login');
              }}
            >
              Back to Sign In
            </button>
          </form>
        )}

        <p style={{ marginTop: 18, fontSize: '0.78rem', color: 'var(--muted)', textAlign: 'center' }}>
          Public self-registration is disabled. Contact a Prakut Super Admin for an invitation.
        </p>
      </div>
    </div>
  );
}
