import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User,
  Webhook,
  X,
} from 'lucide-react';
import { BrokerProvider, ConnectionState, PaperState } from '../types/trading';
import { fmtTime, fmtUsd } from '../utils/format';

type ModalTab = 'account' | 'broker' | 'webhook';

interface ConnectModalProps {
  open: boolean;
  connections: ConnectionState | null;
  onClose: () => void;
  onUpdated: (connections: ConnectionState, state?: PaperState) => void;
  onNotify: (msg: string) => void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: { client_id: string; callback: (resp: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function ConnectModal({ open, connections, onClose, onUpdated, onNotify }: ConnectModalProps) {
  const [tab, setTab] = useState<ModalTab>('account');
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Account form state
  const [clientIdInput, setClientIdInput] = useState('');
  const [showGoogleSetup, setShowGoogleSetup] = useState(false);
  const [localName, setLocalName] = useState('');
  const [localEmail, setLocalEmail] = useState('');
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // Broker form state
  const [provider, setProvider] = useState<BrokerProvider>('alpaca_paper');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [mirrorOrders, setMirrorOrders] = useState(false);
  const [brokerError, setBrokerError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !connections) return;
    setClientIdInput(connections.googleClientId || '');
    setProvider(connections.broker.provider !== 'none' ? connections.broker.provider : 'alpaca_paper');
    setMirrorOrders(connections.broker.mirrorOrders);
    setBrokerError(connections.broker.lastError);
  }, [open, connections]);

  // Load Google Identity Services button if Client ID is configured
  useEffect(() => {
    if (!open || tab !== 'account' || connections?.activeUser) return;
    const cid = connections?.googleClientId;
    if (!cid || !googleBtnRef.current) return;

    const mountBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: cid,
        callback: async ({ credential }) => {
          setBusy(true);
          try {
            const res = await fetch('/api/auth/google', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ credential }),
            });
            const json = await res.json();
            if (json.ok) {
              onUpdated(json.connections, json.state);
              onNotify(`Signed in with Google as ${json.user.name}.`);
            } else {
              onNotify(json.error || 'Google Sign-In failed.');
            }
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
        width: 280,
      });
    };

    if (window.google?.accounts?.id) {
      mountBtn();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = mountBtn;
    document.head.appendChild(script);
  }, [open, tab, connections?.googleClientId, connections?.activeUser, onUpdated, onNotify]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const webhookUrl = `${window.location.protocol}//${window.location.hostname}:3001/api/webhook/tradingview?token=${connections?.webhook.token || ''}`;
  const samplePayload = JSON.stringify(
    {
      action: 'BUY',
      ticker: '{{exchange}}:{{ticker}}',
      price: '{{close}}',
      allocation: 4000,
      comment: 'TradingView Alert Signal',
    },
    null,
    2
  );

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  const handleSaveGoogleClientId = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/auth/google-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ googleClientId: clientIdInput }),
      });
      const json = await res.json();
      if (json.ok) {
        onUpdated(json.connections);
        setShowGoogleSetup(false);
        onNotify('Google OAuth Client ID saved.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLocalSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch('/api/auth/local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: localName, email: localEmail }),
      });
      const json = await res.json();
      if (json.ok) {
        onUpdated(json.connections, json.state);
        setLocalName('');
        setLocalEmail('');
        onNotify(`Signed in as ${json.user.name} (isolated portfolio active).`);
      } else {
        onNotify(json.error || 'Could not sign in.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      const json = await res.json();
      if (json.ok) {
        onUpdated(json.connections, json.state);
        onNotify('Signed out — returned to default workspace.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setBrokerError(null);
    try {
      const res = await fetch('/api/broker/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          apiKey,
          apiSecret,
          mirrorOrders,
          testAfterSave: provider !== 'none',
        }),
      });
      const json = await res.json();
      if (json.connections) onUpdated(json.connections, json.state);
      if (json.ok) {
        setApiKey('');
        setApiSecret('');
        onNotify(provider === 'none' ? 'Broker sync disabled.' : 'Broker Paper API connected & balance synced!');
      } else {
        setBrokerError(json.error || 'Connection failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncBalanceNow = async () => {
    setBusy(true);
    setBrokerError(null);
    try {
      const res = await fetch('/api/broker/sync-balance', { method: 'POST' });
      const json = await res.json();
      if (json.connections) onUpdated(json.connections, json.state);
      if (json.ok) {
        onNotify(`Synced Paper Equity with live broker balance (${fmtUsd(json.accountSummary?.equity)}).`);
      } else {
        setBrokerError(json.error || 'Failed to sync balance.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectBroker = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/broker/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'none', clearKeys: true }),
      });
      const json = await res.json();
      if (json.connections) onUpdated(json.connections);
      setBrokerError(null);
      onNotify('Broker credentials cleared and disconnected.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenWebhook = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/webhook/regenerate', { method: 'POST' });
      const json = await res.json();
      if (json.ok) {
        onUpdated(json.connections);
        onNotify('Generated new TradingView webhook token.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!connections?.webhook.token) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/webhook/tradingview?token=${encodeURIComponent(connections.webhook.token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'BUY',
          ticker: 'BINANCE:BTCUSDT',
          allocation: 2500,
          comment: 'Test alert from Connect Modal',
        }),
      });
      const json = await res.json();
      if (json.connections || json.state) onUpdated(json.connections || connections, json.state);
      if (json.ok) onNotify('Test TradingView Webhook executed on Paper Portfolio!');
      else onNotify(json.error || 'Webhook test failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Account & TradingView Sync">
      <div className="modal-card" style={{ width: 'min(740px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="panel-title" style={{ fontSize: 14 }}>
              <Link2 size={15} className="cyan" />
              Account &amp; TradingView Paper Sync
            </h2>
            <div className="tab-group">
              <button type="button" className={`tab-btn ${tab === 'account' ? 'active' : ''}`} onClick={() => setTab('account')}>
                <User size={12} /> Google / Account
              </button>
              <button type="button" className={`tab-btn ${tab === 'broker' ? 'active' : ''}`} onClick={() => setTab('broker')}>
                <ShieldCheck size={12} /> Broker Sync
              </button>
              <button type="button" className={`tab-btn ${tab === 'webhook' ? 'active' : ''}`} onClick={() => setTab('webhook')}>
                <Webhook size={12} /> TV Webhook
              </button>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close connect modal">
            <X size={13} /> Close
          </button>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* TAB 1: GOOGLE SIGN-IN & ACCOUNT */}
          {tab === 'account' && (
            <>
              <div className="debate-box" style={{ overflow: 'visible', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12 }}>KandleScope Profile &amp; Portfolio Sync</div>
                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Sign in to isolate and persist your own paper portfolio, open positions, trade history, and self-learning generations. TradingView does not expose a direct OAuth login for its built-in Paper Trading simulator, so link Alpaca Paper or the Webhook Bridge in the next tabs to sync directly with TradingView.
                </p>

                {connections?.activeUser ? (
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {connections.activeUser.picture ? (
                        <img
                          src={connections.activeUser.picture}
                          alt={connections.activeUser.name}
                          style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid var(--border-strong)' }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            background: 'var(--cyan-bg)',
                            border: '1px solid var(--cyan-border)',
                            display: 'grid',
                            placeItems: 'center',
                            color: 'var(--cyan)',
                            fontWeight: 700,
                          }}
                        >
                          {connections.activeUser.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                          {connections.activeUser.name}
                          <span className="badge badge-bull">
                            {connections.activeUser.provider === 'google' ? 'Google Verified' : 'Local Profile'}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {connections.activeUser.email}
                        </div>
                      </div>
                    </div>
                    <button type="button" className="btn btn-bear" disabled={busy} onClick={handleSignOut}>
                      <LogOut size={12} /> Sign Out
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {connections?.googleClientId ? (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <div ref={googleBtnRef} />
                        <button type="button" className="btn btn-sm" onClick={() => setShowGoogleSetup((v) => !v)}>
                          Edit Client ID
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          padding: 9,
                          borderRadius: 8,
                          background: '#0b1018',
                          border: '1px dashed var(--border-strong)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          Configure a Google OAuth Web Client ID to enable 1-click Google Sign-In.
                        </span>
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => setShowGoogleSetup((v) => !v)}>
                          Setup Google OAuth
                        </button>
                      </div>
                    )}

                    {showGoogleSetup && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, padding: 9, borderRadius: 8, background: '#0b1018', border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)' }}>
                            Google OAuth 2.0 Web Client ID
                          </span>
                          <a
                            href="https://console.cloud.google.com/apis/credentials"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-sm btn-primary"
                            style={{ textDecoration: 'none' }}
                          >
                            Get Client ID (Google Cloud Console) <ExternalLink size={11} />
                          </a>
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                          1. Create Credentials → <strong>OAuth client ID</strong> → Application type: <strong>Web application</strong>.<br />
                          2. Under <em>Authorized JavaScript origins</em>, add <code className="mono">http://localhost:5173</code>.<br />
                          3. Copy the Client ID ending in <code className="mono">.apps.googleusercontent.com</code> and paste it below.
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <input
                            className="input mono"
                            style={{ flex: 1, minWidth: 240 }}
                            placeholder="123456789-xxx.apps.googleusercontent.com"
                            value={clientIdInput}
                            onChange={(e) => setClientIdInput(e.target.value)}
                          />
                          <button type="button" className="btn btn-primary" disabled={busy} onClick={handleSaveGoogleClientId}>
                            Save Client ID
                          </button>
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleLocalSignIn} style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)' }}>
                        Or sign in with a local trader profile (instant)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr auto', gap: 6 }}>
                        <input
                          className="input"
                          placeholder="Your name"
                          value={localName}
                          onChange={(e) => setLocalName(e.target.value)}
                        />
                        <input
                          className="input"
                          type="email"
                          required
                          placeholder="you@example.com"
                          value={localEmail}
                          onChange={(e) => setLocalEmail(e.target.value)}
                        />
                        <button type="submit" className="btn btn-bull" disabled={busy}>
                          Sign In
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: OFFICIAL BROKER PAPER SYNC */}
          {tab === 'broker' && (
            <form onSubmit={handleSaveBroker} className="debate-box" style={{ overflow: 'visible', gap: 9 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>Official Paper Broker Sync (TradingView Compatible)</span>
                <span className={`badge ${connections?.broker.connected ? 'badge-bull' : 'badge-neutral'}`}>
                  {connections?.broker.connected ? 'CONNECTED' : 'NOT CONNECTED'}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 11, color: 'var(--text-secondary)' }}>
                <strong>Official path to sync with TradingView charts:</strong> Create a free Alpaca Paper account, connect it in TradingView&apos;s <em>Trading Panel</em>, and enter your Alpaca Paper API keys below. AI paper orders executed here will mirror directly onto your TradingView charts.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                  Broker Provider
                  <select
                    className="select"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as BrokerProvider)}
                  >
                    <option value="alpaca_paper">Alpaca Paper (Native in TradingView)</option>
                    <option value="binance_testnet">Binance Spot Testnet</option>
                    <option value="none">Disabled (Local Paper Only)</option>
                  </select>
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, marginTop: 18, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={mirrorOrders}
                    disabled={provider === 'none'}
                    onChange={(e) => setMirrorOrders(e.target.checked)}
                  />
                  Mirror AI paper orders live to broker
                </label>
              </div>

              {provider !== 'none' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                    API Key {connections?.broker.hasApiKey && `(saved: ${connections.broker.apiKeyMasked})`}
                    <input
                      className="input mono"
                      placeholder="Leave blank to keep saved key"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                    />
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                    API Secret {connections?.broker.hasApiSecret && '(saved)'}
                    <input
                      className="input mono"
                      type="password"
                      placeholder="Leave blank to keep saved secret"
                      value={apiSecret}
                      onChange={(e) => setApiSecret(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {brokerError && <div className="warn-banner">{brokerError}</div>}

              {connections?.broker.accountSummary && (
                <div className="kpi-strip" style={{ gridTemplateColumns: 'repeat(3, 1fr)', borderTop: 'none', paddingTop: 0 }}>
                  <div className="kpi-cell">
                    <div className="kpi-stack">
                      <span className="kpi-label">Broker Account</span>
                      <span className="kpi-val">{connections.broker.accountSummary.accountNumber}</span>
                    </div>
                    <span className="badge badge-bull">{connections.broker.accountSummary.status}</span>
                  </div>
                  <div className="kpi-cell">
                    <div className="kpi-stack">
                      <span className="kpi-label">Paper Equity</span>
                      <span className="kpi-val pos">{fmtUsd(connections.broker.accountSummary.equity)}</span>
                    </div>
                    <span className="kpi-sub">{connections.broker.accountSummary.currency}</span>
                  </div>
                  <div className="kpi-cell">
                    <div className="kpi-stack">
                      <span className="kpi-label">Buying Power</span>
                      <span className="kpi-val">{fmtUsd(connections.broker.accountSummary.buyingPower)}</span>
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <a
                    href="https://www.tradingview.com/chart/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    Open TradingView <ExternalLink size={11} />
                  </a>
                  <a
                    href={provider === 'binance_testnet' ? 'https://testnet.binance.vision/' : 'https://app.alpaca.markets/paper/dashboard/overview'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    Get Paper Keys <ExternalLink size={11} />
                  </a>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {connections?.broker.connected && (
                    <button type="button" className="btn btn-bull" disabled={busy} onClick={handleSyncBalanceNow}>
                      <RefreshCw size={12} className={busy ? 'spin' : ''} /> Sync Balance Now
                    </button>
                  )}
                  {connections?.broker.hasApiKey && (
                    <button type="button" className="btn btn-bear" disabled={busy} onClick={handleDisconnectBroker}>
                      Disconnect
                    </button>
                  )}
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    {busy ? <RefreshCw size={12} className="spin" /> : <ShieldCheck size={12} />}
                    Save &amp; Test Connection
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* TAB 3: TRADINGVIEW WEBHOOK BRIDGE */}
          {tab === 'webhook' && (
            <div className="debate-box" style={{ overflow: 'visible', gap: 9 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontWeight: 700, fontSize: 12 }}>TradingView Alert Webhook Bridge</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Received: {connections?.webhook.receivedCount ?? 0} alerts
                  {connections?.webhook.lastReceivedAt ? ` · last ${fmtTime(connections.webhook.lastReceivedAt)}` : ''}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 11, color: 'var(--text-secondary)' }}>
                Trigger paper orders in KandleScope directly from TradingView Alerts (Pine Script strategies or indicator alerts). Use a public tunnel (e.g. Cloudflare Tunnel / ngrok) when receiving alerts from TradingView cloud.
              </p>

              <div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginBottom: 4 }}>Webhook URL</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input mono" readOnly style={{ flex: 1 }} value={webhookUrl} />
                  <button type="button" className="btn btn-sm" onClick={() => copyText('url', webhookUrl)}>
                    {copiedKey === 'url' ? <Check size={12} className="pos" /> : <Copy size={12} />}
                    {copiedKey === 'url' ? 'Copied' : 'Copy'}
                  </button>
                  <button type="button" className="btn btn-sm" disabled={busy} onClick={handleRegenWebhook}>
                    Regenerate
                  </button>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Alert JSON Payload Template</span>
                  <button type="button" className="btn btn-sm" onClick={() => copyText('payload', samplePayload)}>
                    {copiedKey === 'payload' ? <Check size={12} className="pos" /> : <Copy size={12} />}
                    {copiedKey === 'payload' ? 'Copied' : 'Copy JSON'}
                  </button>
                </div>
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 8,
                    borderRadius: 7,
                    background: '#0a0e15',
                    border: '1px solid var(--border)',
                    fontSize: 10.5,
                    color: '#a5f3fc',
                    overflowX: 'auto',
                  }}
                >
                  {samplePayload}
                </pre>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Supports actions: <code className="mono">BUY</code>, <code className="mono">SELL</code>, <code className="mono">SHORT</code>, <code className="mono">CLOSE</code>
                </span>
                <button type="button" className="btn btn-bull" disabled={busy} onClick={handleTestWebhook}>
                  <Webhook size={12} /> Send Test Alert (BUY BTCUSDT)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
