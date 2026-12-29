import { useEffect, useState } from 'react';
import { getAddress } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import {
  Check,
  Coins,
  Copy,
  ExternalLink,
  Lock,
  LogOut,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { WalletState, WalletTier } from '../types/trading';

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
  isMetaMask?: boolean;
  isRabby?: boolean;
  isCoinbaseWallet?: boolean;
}

interface DiscoveredWallet {
  uuid: string;
  name: string;
  icon?: string;
  provider: Eip1193Provider;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

interface WalletModalProps {
  open: boolean;
  wallet: WalletState | null;
  highlightMessage?: string | null;
  onClose: () => void;
  onUpdated: (wallet: WalletState) => void;
  onNotify: (msg: string) => void;
}

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function buildSiweVerificationMessage(params: {
  address: string;
  sessionId: string;
  nonce: string;
  issuedAt: string;
  expirationTime?: string;
  chainId: number;
  tokenSymbol: string;
}) {
  const checksummed = getAddress(params.address);
  return createSiweMessage({
    domain: window.location.host,
    address: checksummed,
    statement: `Sign in to KandleScope to verify your $${params.tokenSymbol} balance. Off-chain signature only (no gas fee).`,
    uri: window.location.origin,
    version: '1',
    chainId: Number(params.chainId),
    nonce: params.nonce,
    issuedAt: new Date(params.issuedAt),
    expirationTime: params.expirationTime ? new Date(params.expirationTime) : undefined,
    requestId: params.sessionId,
  });
}

function tierBadgeClass(tier: WalletTier) {
  if (tier === 'quant') return 'badge-violet';
  if (tier === 'pro') return 'badge-bull';
  return 'badge-neutral';
}

export function WalletModal({
  open,
  wallet,
  highlightMessage,
  onClose,
  onUpdated,
  onNotify,
}: WalletModalProps) {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedContract, setCopiedContract] = useState(false);

  // Discover EIP-6963 injected wallets + fallback to window.ethereum
  useEffect(() => {
    if (!open) return;
    setError(null);
    const found = new Map<string, DiscoveredWallet>();

    const onAnnounce = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail?.provider || !detail?.info?.uuid) return;
      found.set(detail.info.uuid, {
        uuid: detail.info.uuid,
        name: detail.info.name || 'Injected Wallet',
        icon: detail.info.icon,
        provider: detail.provider,
      });
      setWallets(Array.from(found.values()));
    };

    window.addEventListener('eip6963:announceProvider', onAnnounce);
    window.dispatchEvent(new Event('eip6963:requestProvider'));

    const timer = setTimeout(() => {
      if (found.size === 0 && window.ethereum) {
        const name = window.ethereum.isRabby
          ? 'Rabby Wallet'
          : window.ethereum.isCoinbaseWallet
          ? 'Coinbase Wallet'
          : window.ethereum.isMetaMask
          ? 'MetaMask'
          : 'Browser Wallet';
        setWallets([{ uuid: 'injected-default', name, provider: window.ethereum }]);
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const chainId = wallet?.chainId ?? 84532;
  const chainHex = `0x${chainId.toString(16)}`;
  const chainName = wallet?.chainName || 'Base Sepolia';
  const tokenSymbol = wallet?.tokenSymbol || 'KANDLE';
  const tokenAddress = wallet?.tokenAddress || '0x24a2b46e0861f0831dbde17f81d83ed38442ee46';
  const explorerUrl = wallet?.explorerUrl || 'https://sepolia.basescan.org';
  const rpcUrl = wallet?.rpcUrl || 'https://sepolia.base.org';
  const proMin = wallet?.proMin ?? 10000;
  const quantMin = wallet?.quantMin ?? 50000;
  const activeTier: WalletTier = wallet?.tier || 'free';

  const ensureTargetChain = async (provider: Eip1193Provider) => {
    try {
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: chainHex }],
      });
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        await provider.request({
          method: 'wallet_addEthereumChain',
          params: [
            {
              chainId: chainHex,
              chainName,
              nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
              rpcUrls: [rpcUrl],
              blockExplorerUrls: [explorerUrl],
            },
          ],
        });
      }
      // If user declined network switch, we can still sign off-chain because backend reads RPC directly.
    }
  };

  const handleConnect = async (provider: Eip1193Provider) => {
    setBusy(true);
    setError(null);
    try {
      const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
      const rawAddress = accounts?.[0];
      if (!rawAddress) {
        throw new Error('No wallet account was selected.');
      }
      const address = getAddress(rawAddress);

      await ensureTargetChain(provider);

      const nonceRes = await fetch('/api/wallet/nonce', { method: 'POST' });
      const nonceJson = await nonceRes.json();
      if (!nonceRes.ok || !nonceJson.ok) {
        throw new Error(nonceJson.error || 'Failed to request verification nonce.');
      }

      const message = buildSiweVerificationMessage({
        address,
        sessionId: nonceJson.sessionId,
        nonce: nonceJson.nonce,
        issuedAt: nonceJson.issuedAt,
        expirationTime: nonceJson.expirationTime,
        chainId: nonceJson.chainId,
        tokenSymbol: nonceJson.tokenSymbol,
      });

      const signature = (await provider.request({
        method: 'personal_sign',
        params: [message, address],
      })) as string;

      const verifyRes = await fetch('/api/wallet/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, message, signature }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyRes.ok || !verifyJson.ok) {
        throw new Error(verifyJson.error || 'Wallet verification failed.');
      }

      onUpdated(verifyJson.wallet);
      onNotify(
        `Wallet verified (${verifyJson.wallet.tier.toUpperCase()} · ${verifyJson.wallet.balanceFormatted} $${verifyJson.wallet.tokenSymbol}).`
      );
    } catch (err: unknown) {
      const e = err as { code?: number; message?: string };
      if (e?.code === 4001) {
        setError('Signature request was rejected in your wallet.');
      } else {
        setError(e?.message || 'Failed to connect wallet.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch('/api/wallet/status?refresh=1');
      if (res.ok) {
        const next: WalletState = await res.json();
        onUpdated(next);
        onNotify(`Balance refreshed: ${next.balanceFormatted} $${next.tokenSymbol} (${next.tier.toUpperCase()}).`);
      }
    } catch {
      setError('Failed to refresh on-chain balance.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/wallet/disconnect', { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.wallet) {
        onUpdated(json.wallet);
        onNotify('Wallet disconnected.');
      }
    } catch {
      setError('Failed to disconnect wallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleWatchToken = async () => {
    const provider = wallets[0]?.provider || window.ethereum;
    if (!provider) {
      setError('No browser wallet detected to import token.');
      return;
    }
    try {
      await ensureTargetChain(provider);
      await provider.request({
        method: 'wallet_watchAsset',
        params: {
          type: 'ERC20',
          options: {
            address: tokenAddress,
            symbol: tokenSymbol,
            decimals: wallet?.tokenDecimals ?? 18,
          },
        },
      });
      onNotify(`$${tokenSymbol} import prompt sent to your wallet.`);
    } catch (err: unknown) {
      const e = err as { message?: string };
      setError(e?.message || 'Could not add token to wallet.');
    }
  };

  const copyText = (val: string, which: 'addr' | 'contract') => {
    navigator.clipboard?.writeText(val).then(() => {
      if (which === 'addr') {
        setCopiedAddr(true);
        setTimeout(() => setCopiedAddr(false), 1600);
      } else {
        setCopiedContract(true);
        setTimeout(() => setCopiedContract(false), 1600);
      }
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 520, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: 'var(--cyan-bg)',
                border: '1px solid var(--cyan-border)',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--cyan)',
              }}
            >
              <Coins size={15} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                ${tokenSymbol} Token Access
              </h2>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {chainName} (Chain {chainId}) · {wallet?.gateMode === 'mainnet' ? 'Mainnet' : wallet?.gateMode === 'off' ? 'Gate Disabled' : 'Testnet Gate'}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close wallet modal">
            <X size={13} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {highlightMessage && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 7,
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#fcd34d',
                fontSize: 11.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 7,
              }}
            >
              <Lock size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{highlightMessage}</span>
            </div>
          )}

          {error && (
            <div
              style={{
                padding: '8px 10px',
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

          {wallet?.connected && wallet.address ? (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <ShieldCheck size={15} className="pos" />
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                    {shortAddr(wallet.address)}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '2px 5px' }}
                    onClick={() => copyText(wallet.address!, 'addr')}
                    title="Copy wallet address"
                  >
                    {copiedAddr ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                  <a
                    href={`${explorerUrl}/address/${wallet.address}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm"
                    style={{ padding: '2px 5px', textDecoration: 'none' }}
                    title="View on BaseScan"
                  >
                    <ExternalLink size={11} />
                  </a>
                </div>
                <span className={`badge ${tierBadgeClass(activeTier)}`}>
                  {activeTier === 'quant' && <Sparkles size={10} style={{ marginRight: 3 }} />}
                  {activeTier.toUpperCase()} TIER
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                }}
              >
                <div className="kpi-cell" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '7px 9px' }}>
                  <span className="kpi-label">Verified Balance</span>
                  <span className="kpi-val cyan mono" style={{ fontSize: 14 }}>
                    {wallet.balanceFormatted} ${tokenSymbol}
                  </span>
                </div>
                <div className="kpi-cell" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '7px 9px' }}>
                  <span className="kpi-label">Walk-Forward Quota (Today)</span>
                  <span className="kpi-val mono" style={{ fontSize: 14 }}>
                    {wallet.entitlements.maxWalkForwardRunsPerDay >= 9999
                      ? 'Unlimited'
                      : `${wallet.walkForwardRunsToday} / ${wallet.entitlements.maxWalkForwardRunsPerDay}`}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={handleRefresh}
                  disabled={refreshing || busy}
                >
                  <RefreshCw size={11} className={refreshing ? 'spin' : ''} />
                  {refreshing ? 'Checking...' : 'Refresh Balance'}
                </button>
                <button type="button" className="btn btn-sm" onClick={handleWatchToken} disabled={busy}>
                  <PlusCircle size={11} />
                  Add ${tokenSymbol} to Wallet
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ marginLeft: 'auto', color: '#fca5a5' }}
                  onClick={handleDisconnect}
                  disabled={busy}
                >
                  <LogOut size={11} />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                padding: 12,
                borderRadius: 8,
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
            >
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Connect your EVM wallet and sign a free off-chain message to verify your{' '}
                <strong style={{ color: 'var(--cyan)' }}>${tokenSymbol}</strong> balance on{' '}
                <strong>{chainName}</strong>. No gas fee or token transfer is required.
              </div>

              {wallets.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {wallets.map((w) => (
                    <button
                      key={w.uuid}
                      type="button"
                      className="btn btn-primary"
                      style={{ justifyContent: 'center', padding: '8px 12px', fontSize: 12 }}
                      disabled={busy}
                      onClick={() => handleConnect(w.provider)}
                    >
                      {w.icon ? (
                        <img src={w.icon} alt="" style={{ width: 16, height: 16, borderRadius: 4 }} />
                      ) : (
                        <Wallet size={14} />
                      )}
                      {busy ? 'Waiting for wallet signature...' : `Connect with ${w.name}`}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  No injected EVM wallet detected in this browser. Install{' '}
                  <a href="https://rabby.io" target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>
                    Rabby
                  </a>
                  ,{' '}
                  <a href="https://metamask.io" target="_blank" rel="noreferrer" style={{ color: 'var(--cyan)' }}>
                    MetaMask
                  </a>
                  , or{' '}
                  <a
                    href="https://www.coinbase.com/wallet"
                    target="_blank"
                    rel="noreferrer"
                    style={{ color: 'var(--cyan)' }}
                  >
                    Coinbase Wallet
                  </a>
                  , then reload this page.
                </div>
              )}
            </div>
          )}

          {/* Tier Matrix */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Access Tiers (Non-Custodial Hold)
            </div>
            <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 7 }}>
              <table className="data-table compact-table">
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th>Min Hold</th>
                    <th>Strategies</th>
                    <th className="right">Walk-Forward/Day</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={activeTier === 'free' ? { background: 'rgba(148,163,184,0.08)' } : undefined}>
                    <td><span className="badge badge-neutral">FREE</span></td>
                    <td className="mono">0</td>
                    <td>NFI-X8, Jesse Trend</td>
                    <td className="right mono">2</td>
                  </tr>
                  <tr style={activeTier === 'pro' ? { background: 'rgba(16,185,129,0.09)' } : undefined}>
                    <td><span className="badge badge-bull">PRO</span></td>
                    <td className="mono">{proMin.toLocaleString('en-US')} ${tokenSymbol}</td>
                    <td>All 4 Agents (+ Meta-Agent)</td>
                    <td className="right mono">20</td>
                  </tr>
                  <tr style={activeTier === 'quant' ? { background: 'rgba(139,92,246,0.12)' } : undefined}>
                    <td><span className="badge badge-violet">QUANT</span></td>
                    <td className="mono">{quantMin.toLocaleString('en-US')} ${tokenSymbol}</td>
                    <td>All 4 + Priority / PulseScope</td>
                    <td className="right mono">Unlimited</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Contract Transparency Footer */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '7px 10px',
              borderRadius: 7,
              background: 'rgba(15, 23, 42, 0.5)',
              border: '1px solid var(--border)',
              fontSize: 10.5,
              color: 'var(--text-muted)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span>Contract:</span>
              <span className="mono" style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {shortAddr(tokenAddress)}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '2px 6px' }}
                onClick={() => copyText(tokenAddress, 'contract')}
              >
                {copiedContract ? <Check size={10} /> : <Copy size={10} />}
                {copiedContract ? 'Copied' : 'Copy'}
              </button>
              <a
                href={`${explorerUrl}/address/${tokenAddress}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-sm"
                style={{ padding: '2px 6px', textDecoration: 'none' }}
              >
                <ExternalLink size={10} />
                BaseScan
              </a>
              {wallet?.dexBuyUrl && (
                <a
                  href={wallet.dexBuyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-primary"
                  style={{ padding: '2px 6px', textDecoration: 'none' }}
                >
                  <ExternalLink size={10} />
                  Buy ${tokenSymbol}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
