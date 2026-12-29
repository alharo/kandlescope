import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, LogOut, X } from 'lucide-react';
import { AuthState, PaperState } from '../types/trading';

interface GoogleAuthModalProps {
  open: boolean;
  auth: AuthState | null;
  onClose: () => void;
  onUpdated: (auth: AuthState, state?: PaperState) => void;
  onNotify: (msg: string) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: { client_id: string; callback: (resp: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
          disableAutoSelect?: () => void;
        };
      };
    };
  }
}

const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client?hl=en';

export function GoogleLogo({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.28 6.6l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75z"
      />
    </svg>
  );
}

export function GoogleAuthModal({ open, auth, onClose, onUpdated, onNotify }: GoogleAuthModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientIdInput, setClientIdInput] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setClientIdInput(auth?.googleClientId || '');
    setError(null);
    setShowSetup(false);
  }, [open, auth?.googleClientId]);

  useEffect(() => {
    if (!open || auth?.activeUser) return;
    const cid = auth?.googleClientId;
    if (!cid || !googleBtnRef.current) return;

    let cancelled = false;
    const mountBtn = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: cid,
        callback: async ({ credential }) => {
          setBusy(true);
          setError(null);
          try {
            const res = await fetch('/api/auth/google', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential }),
            });
            const json = await res.json();
            if (res.ok && json.ok) {
              onUpdated(json.auth, json.state);
              onNotify(`Signed in with Google as ${json.user.name}.`);
              onClose();
            } else {
              setError(json.error || 'Google Sign-In failed.');
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        locale: 'en',
        width: 320,
      });
    };

    if (window.google?.accounts?.id) {
      mountBtn();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`) as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', mountBtn);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', mountBtn);
      };
    }

    const script = document.createElement('script');
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', mountBtn);
    document.head.appendChild(script);
    return () => {
      cancelled = true;
      script.removeEventListener('load', mountBtn);
    };
  }, [open, auth?.googleClientId, auth?.activeUser, onUpdated, onNotify, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const origin = window.location.origin;
  const user = auth?.activeUser ?? null;
  const hasClientId = Boolean(auth?.googleClientId);
  const showSetupForm = !hasClientId || (showSetup && !auth?.clientIdManagedByEnv);

  const handleCopyOrigin = () => {
    navigator.clipboard?.writeText(origin).then(() => {
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 1800);
    });
  };

  const handleSaveClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/google-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleClientId: clientIdInput }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        onUpdated(json.auth);
        setShowSetup(false);
        onNotify('Google OAuth Client ID saved.');
      } else {
        setError(json.error || 'Could not save Google Client ID.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save Google Client ID.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      window.google?.accounts?.id?.disableAutoSelect?.();
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.ok) {
        onUpdated(json.auth, json.state);
        onNotify('Signed out — returned to guest workspace.');
      } else {
        setError(json.error || 'Could not sign out.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Sign in with Google">
      <div className="modal-card" style={{ width: 'min(460px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <h2 className="panel-title" style={{ fontSize: 14 }}>
            <GoogleLogo size={16} />
            Google Account
          </h2>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close Google sign-in modal">
            <X size={13} /> Close
          </button>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {error && <div className="warn-banner">{error}</div>}

          {user ? (
            <div className="debate-box" style={{ overflow: 'visible', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: 10,
                  borderRadius: 8,
                  background: '#0b1018',
                  border: '1px solid var(--bull-border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  {user.picture ? (
                    <img
                      src={user.picture}
                      alt={user.name}
                      referrerPolicy="no-referrer"
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        border: '1px solid var(--border-strong)',
                        flexShrink: 0,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        background: 'var(--cyan-bg)',
                        border: '1px solid var(--cyan-border)',
                        display: 'grid',
                        placeItems: 'center',
                        color: 'var(--cyan)',
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {user.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {user.name}
                      </span>
                      <span className="badge badge-bull">Google Verified</span>
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {user.email}
                    </div>
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Your paper portfolio, open positions, trade history, and AI self-learning generations are isolated and synced to this Google account.
              </p>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-bear" disabled={busy} onClick={handleSignOut}>
                  <LogOut size={12} /> Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="debate-box" style={{ overflow: 'visible', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                Sign in with Google to get an isolated, persistent paper trading portfolio, trade history, and AI learning generations synced to your account.
              </p>

              {hasClientId && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                    padding: '12px 10px',
                    borderRadius: 8,
                    background: '#0b1018',
                    border: '1px solid var(--border)',
                  }}
                >
                  <div ref={googleBtnRef} />
                  {!auth?.clientIdManagedByEnv && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowSetup((v) => !v)}
                    >
                      {showSetup ? 'Hide Client ID' : 'Change Google Client ID'}
                    </button>
                  )}
                </div>
              )}

              {showSetupForm && (
                <form
                  onSubmit={handleSaveClientId}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    padding: 10,
                    borderRadius: 8,
                    background: '#0b1018',
                    border: '1px dashed var(--border-strong)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      Google OAuth 2.0 Web Client ID
                    </span>
                    <a
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-sm btn-primary"
                      style={{ textDecoration: 'none' }}
                    >
                      Google Cloud Console <ExternalLink size={11} />
                    </a>
                  </div>

                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    1. Create Credentials → <strong>OAuth client ID</strong> → <strong>Web application</strong>.<br />
                    2. Add this origin to <em>Authorized JavaScript origins</em>:
                  </div>

                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <code
                      className="mono"
                      style={{
                        flex: 1,
                        padding: '5px 8px',
                        borderRadius: 6,
                        background: '#080b10',
                        border: '1px solid var(--border)',
                        fontSize: 11,
                        color: '#67e8f9',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {origin}
                    </code>
                    <button type="button" className="btn btn-sm" onClick={handleCopyOrigin}>
                      {copiedOrigin ? <Check size={12} className="pos" /> : <Copy size={12} />}
                      {copiedOrigin ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      className="input mono"
                      style={{ flex: 1, minWidth: 220 }}
                      placeholder="123456789-xxx.apps.googleusercontent.com"
                      value={clientIdInput}
                      onChange={(e) => setClientIdInput(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary" disabled={busy}>
                      Save Client ID
                    </button>
                  </div>

                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    Tip: Set <code className="mono">GOOGLE_CLIENT_ID</code> in your server or Cloudflare Pages environment variables to enable 1-click Google Sign-In for all visitors automatically.
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
