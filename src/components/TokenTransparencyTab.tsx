import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Coins,
  Copy,
  ExternalLink,
  Lock,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { AlertChannel, AlertConfigState, WalletState } from '../types/trading';
import { fmtTime } from '../utils/format';

interface TokenTransparencyTabProps {
  wallet: WalletState | null;
  onOpenWallet: (highlight?: string) => void;
  onNotify: (msg: string) => void;
}

const ALLOCATIONS = [
  {
    label: 'Public DEX Liquidity (LP Locked 1–2Y)',
    pct: 60,
    tokens: '60,000,000',
    color: '#10B981',
  },
  {
    label: 'Ecosystem & Community Rewards',
    pct: 15,
    tokens: '15,000,000',
    color: '#06B6D4',
  },
  {
    label: 'Treasury & Infrastructure (Safe Multisig)',
    pct: 15,
    tokens: '15,000,000',
    color: '#8B5CF6',
  },
  {
    label: 'Team / Founder (6m Cliff + 18–24m Vest)',
    pct: 10,
    tokens: '10,000,000',
    color: '#F59E0B',
  },
];

export function TokenTransparencyTab({ wallet, onOpenWallet, onNotify }: TokenTransparencyTabProps) {
  const [alerts, setAlerts] = useState<AlertConfigState | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [channel, setChannel] = useState<AlertChannel>('discord');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [minConviction, setMinConviction] = useState(65);
  const [notifyOnOpen, setNotifyOnOpen] = useState(true);
  const [notifyOnClose, setNotifyOnClose] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const tokenSymbol = wallet?.tokenSymbol || 'KANDLE';
  const tokenAddress = wallet?.tokenAddress || '0x24a2b46e0861f0831dbde17f81d83ed38442ee46';
  const chainName = wallet?.chainName || 'Base Sepolia';
  const chainId = wallet?.chainId ?? 84532;
  const explorerUrl = wallet?.explorerUrl || 'https://sepolia.basescan.org';
  const quantMin = wallet?.quantMin ?? 50000;
  const isQuantUnlocked = Boolean(wallet?.entitlements?.webhookAlertsEnabled);

  const loadAlerts = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts/config');
      if (!res.ok) return;
      const json: AlertConfigState = await res.json();
      setAlerts(json);
      setEnabled(json.enabled);
      setChannel(json.channel);
      setTelegramChatId(json.telegramChatId || '');
      setMinConviction(json.minConviction ?? 65);
      setNotifyOnOpen(json.notifyOnOpen !== false);
      setNotifyOnClose(json.notifyOnClose !== false);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts, wallet?.connected, wallet?.tier]);

  const handleCopyContract = () => {
    navigator.clipboard?.writeText(tokenAddress).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/alerts/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          channel,
          webhookUrl: webhookUrl.trim() || undefined,
          telegramBotToken: telegramBotToken.trim() || undefined,
          telegramChatId: telegramChatId.trim(),
          minConviction,
          notifyOnOpen,
          notifyOnClose,
        }),
      });
      const json = await res.json();
      if (res.status === 403 && json.code === 'TOKEN_GATE_REQUIRED') {
        onOpenWallet(json.error);
        return;
      }
      if (!res.ok || !json.ok) {
        setError(json.error || 'Failed to save alert settings.');
        return;
      }
      setAlerts(json.alerts);
      setWebhookUrl('');
      setTelegramBotToken('');
      onNotify('QUANT Signal Alert settings saved.');
    } catch {
      setError('Failed to save alert settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const res = await fetch('/api/alerts/test', { method: 'POST' });
      const json = await res.json();
      if (res.status === 403 && json.code === 'TOKEN_GATE_REQUIRED') {
        onOpenWallet(json.error);
        return;
      }
      if (json.alerts) setAlerts(json.alerts);
      if (!res.ok || !json.ok) {
        setError(json.error || 'Test alert delivery failed.');
        return;
      }
      onNotify(`Test signal delivered (${json.status || 'OK'})!`);
    } catch {
      setError('Test alert delivery failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="learn-split">
      {/* Left Column: $KANDLE Tokenomics & On-Chain Transparency */}
      <div className="learn-col">
        <div className="sub-panel" style={{ flex: '0 0 auto' }}>
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Coins size={13} className="cyan" />
              ${tokenSymbol} On-Chain Transparency
            </span>
            <span className="badge badge-bull">
              {wallet?.gateMode === 'mainnet' ? 'Base Mainnet' : `${chainName} (${chainId})`}
            </span>
          </div>

          <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div className="params-strip">
              {[
                { label: 'Total Supply', val: '100,000,000' },
                { label: 'Buy / Sell Tax', val: '0% / 0%' },
                { label: 'Mint Function', val: 'Disabled' },
                { label: 'Burnable', val: 'ERC20Burnable' },
                { label: 'Standard', val: 'OpenZeppelin v5' },
                { label: 'Sign-In', val: 'EIP-4361 SIWE' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="kpi-cell"
                  style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 0, padding: '3px 7px' }}
                >
                  <span className="kpi-label" style={{ fontSize: 9.5 }}>{item.label}</span>
                  <span className="kpi-val cyan" style={{ fontSize: 11 }}>{item.val}</span>
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
                padding: '6px 9px',
                borderRadius: 7,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                fontSize: 11,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, maxWidth: '100%', flex: '1 1 200px' }}>
                <ShieldCheck size={13} className="pos" style={{ flexShrink: 0 }} />
                <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>Contract:</span>
                <span className="mono" style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere', minWidth: 0, fontSize: 10.5 }}>
                  {tokenAddress}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                <button type="button" className="btn btn-sm" onClick={handleCopyContract}>
                  {copied ? <Check size={10} /> : <Copy size={10} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={`${explorerUrl}/address/${tokenAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={10} />
                  BaseScan
                </a>
                {wallet?.blockscoutUrl && (
                  <a
                    href={`${wallet.blockscoutUrl}/address/${tokenAddress}?tab=contract`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-bull"
                    style={{ textDecoration: 'none' }}
                    title="Verified Solidity source code on Blockscout"
                  >
                    <ShieldCheck size={10} />
                    Verified Source
                  </a>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {wallet?.dexBuyUrl ? (
                <a
                  href={wallet.dexBuyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-primary"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={10} />
                  Buy ${tokenSymbol} on DEX
                </a>
              ) : null}
              {wallet?.lpLockUrl ? (
                <a
                  href={wallet.lpLockUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-bull"
                  style={{ textDecoration: 'none' }}
                >
                  <Lock size={10} />
                  LP Lock Proof
                </a>
              ) : (
                <span className="badge badge-neutral">LP Lock: Pending Mainnet</span>
              )}
              {wallet?.vestingUrl ? (
                <a
                  href={wallet.vestingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-violet"
                  style={{ textDecoration: 'none' }}
                >
                  <ShieldCheck size={10} />
                  Team Vesting Proof
                </a>
              ) : (
                <span className="badge badge-neutral">Team Vesting: Pending Mainnet</span>
              )}
              {wallet?.treasuryAddress ? (
                <a
                  href={`${explorerUrl}/address/${wallet.treasuryAddress}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={10} />
                  Safe Treasury
                </a>
              ) : null}
            </div>
          </div>
        </div>

        <div className="sub-panel" style={{ flex: '1 1 auto' }}>
          <div className="sub-head">
            <span>Tokenomics Allocation (Fixed 100M ${tokenSymbol})</span>
            <span className="badge badge-violet">Software Utility Token</span>
          </div>
          <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ALLOCATIONS.map((a) => (
              <div key={a.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '2px 8px', fontSize: 11 }}>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{a.label}</span>
                  <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                    {a.pct}% · {a.tokens}
                  </span>
                </div>
                <div className="bar-track" style={{ height: 6 }}>
                  <div className="bar-fill" style={{ width: `${a.pct}%`, background: a.color }} />
                </div>
              </div>
            ))}

            <div
              style={{
                marginTop: 6,
                padding: '7px 9px',
                borderRadius: 7,
                background: 'rgba(15, 23, 42, 0.45)',
                border: '1px solid var(--border)',
                fontSize: 10.5,
                color: 'var(--text-muted)',
                lineHeight: 1.45,
              }}
            >
              <strong style={{ color: 'var(--text-secondary)' }}>Utility Disclaimer:</strong> ${tokenSymbol} is a
              non-custodial software utility token used solely to unlock KandleScope PRO/QUANT analytics, walk-forward
              quotas, and webhook alerts. It is not an investment contract, equity, or promise of trading profit.
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: QUANT Real-Time Signal Alerts */}
      <div className="learn-col">
        <div className="sub-panel" style={{ flex: '1 1 auto' }}>
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <BellRing size={13} className="amber" />
              QUANT Real-Time Signal Alerts
            </span>
            {isQuantUnlocked ? (
              <span className="badge badge-violet">
                <Sparkles size={10} style={{ marginRight: 3 }} />
                QUANT UNLOCKED
              </span>
            ) : (
              <span className="badge badge-neutral">
                <Lock size={10} style={{ marginRight: 3 }} />
                REQUIRES {quantMin.toLocaleString('en-US')} ${tokenSymbol}
              </span>
            )}
          </div>

          <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!isQuantUnlocked ? (
              <div
                style={{
                  padding: 14,
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  <Lock size={15} className="amber" />
                  Unlock Live Discord, Telegram &amp; Webhook Alerts
                </div>
                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Hold at least <strong className="mono">{quantMin.toLocaleString('en-US')} ${tokenSymbol}</strong> in
                  your wallet to receive instant real-time notifications whenever KandleScope opens high-conviction
                  LONG/SHORT setups or closes positions with PnL attribution.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() =>
                    onOpenWallet(
                      `Hold >= ${quantMin.toLocaleString('en-US')} $${tokenSymbol} to unlock QUANT Real-Time Signal Alerts.`
                    )
                  }
                >
                  <Sparkles size={12} />
                  Connect Wallet to Unlock QUANT
                </button>
              </div>
            ) : (
              <>
                {error && (
                  <div
                    style={{
                      padding: '7px 10px',
                      borderRadius: 7,
                      background: 'rgba(239, 68, 68, 0.12)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#fca5a5',
                      fontSize: 11.5,
                    }}
                  >
                    {error}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => setEnabled(e.target.checked)}
                    />
                    <Bell size={13} className={enabled ? 'pos' : ''} />
                    Enable Live Signal Delivery
                  </label>
                  <select
                    className="select"
                    aria-label="Alert Channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as AlertChannel)}
                  >
                    <option value="discord">Discord Webhook</option>
                    <option value="telegram">Telegram Bot</option>
                    <option value="webhook">Custom HTTPS Webhook</option>
                  </select>
                </div>

                {channel === 'telegram' ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                      Telegram Bot Token {alerts?.hasTelegramToken && <span className="pos">(Saved)</span>}
                      <input
                        type="password"
                        className="input"
                        placeholder={alerts?.hasTelegramToken ? '•••••••• (leave blank to keep)' : '123456:ABC-DEF...'}
                        value={telegramBotToken}
                        onChange={(e) => setTelegramBotToken(e.target.value)}
                      />
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                      Telegram Chat ID
                      <input
                        type="text"
                        className="input"
                        placeholder="-1001234567890"
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                      />
                    </label>
                  </div>
                ) : (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, color: 'var(--text-secondary)' }}>
                    {channel === 'discord' ? 'Discord Webhook URL' : 'Custom HTTPS Webhook URL'}{' '}
                    {alerts?.hasWebhookUrl && (
                      <span className="mono pos" style={{ fontSize: 10 }}>
                        (Saved: {alerts.webhookUrlPreview})
                      </span>
                    )}
                    <input
                      type="url"
                      className="input"
                      placeholder={
                        channel === 'discord'
                          ? 'https://discord.com/api/webhooks/...'
                          : 'https://your-endpoint.example.com/kandlescope'
                      }
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                    />
                  </label>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, fontSize: 11.5 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ color: 'var(--text-secondary)' }}>Min Conviction:</span>
                    <input
                      type="number"
                      min={40}
                      max={95}
                      className="input"
                      style={{ width: 64, padding: '3px 6px' }}
                      value={minConviction}
                      onChange={(e) => setMinConviction(Number(e.target.value) || 65)}
                    />
                    <span className="mono">%</span>
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={notifyOnOpen} onChange={(e) => setNotifyOnOpen(e.target.checked)} />
                    Entry Signals
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={notifyOnClose} onChange={(e) => setNotifyOnClose(e.target.checked)} />
                    Exit / PnL Alerts
                  </label>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <button type="button" className="btn btn-primary" disabled={saving || testing} onClick={handleSave}>
                    <Save size={12} />
                    {saving ? 'Saving...' : 'Save Alert Config'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-amber"
                    disabled={testing || saving || (!alerts?.hasWebhookUrl && !alerts?.hasTelegramToken)}
                    onClick={handleTest}
                    title="Save your webhook/bot first, then send a test notification"
                  >
                    <Send size={12} />
                    {testing ? 'Sending...' : 'Send Test Signal'}
                  </button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 8,
                    marginTop: 2,
                  }}
                >
                  <div className="kpi-cell" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '6px 9px' }}>
                    <span className="kpi-label">Alerts Sent</span>
                    <span className="kpi-val cyan mono">{alerts?.sentCount ?? 0}</span>
                  </div>
                  <div className="kpi-cell" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '6px 9px' }}>
                    <span className="kpi-label">Last Delivery</span>
                    <span className="kpi-val" style={{ fontSize: 11 }}>
                      {alerts?.lastStatus
                        ? `${alerts.lastStatus}${alerts.lastSentAt ? ` · ${fmtTime(alerts.lastSentAt)}` : ''}`
                        : 'Not sent yet'}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
