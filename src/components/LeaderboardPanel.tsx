import { useCallback, useEffect, useState } from 'react';
import { Award, Crown, Lock, Radio, RefreshCw, Share2, Trash2, Trophy, Upload, Zap } from 'lucide-react';
import { LeaderboardEntry, PaperState, WalletState } from '../types/trading';
import { fmtPct, fmtStrategyShort, fmtTime, fmtUsd } from '../utils/format';
import { sharePortfolioCard } from '../utils/shareCard';

interface LeaderboardPanelProps {
  state: PaperState;
  wallet: WalletState | null;
  autoPublish: boolean;
  autoRefresh: boolean;
  onToggleAutoPublish: () => void;
  onToggleAutoRefresh: () => void;
  onOpenWallet: (msg?: string) => void;
  onNotify: (msg: string) => void;
}

export function LeaderboardPanel({
  state,
  wallet,
  autoPublish,
  autoRefresh,
  onToggleAutoPublish,
  onToggleAutoRefresh,
  onOpenWallet,
  onNotify,
}: LeaderboardPanelProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPublish, setBusyPublish] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [alias, setAlias] = useState<string>(() => localStorage.getItem('ks_lb_alias') || '');

  const isProOrQuant = wallet
    ? wallet.gateMode === 'off' || wallet.tier === 'pro' || wallet.tier === 'quant'
    : false;
  const refreshIntervalMs = wallet?.tier === 'quant' ? 10000 : 15000;

  const fetchLeaderboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/leaderboard');
      if (res.ok) {
        const json = await res.json();
        setEntries(json.entries || []);
        setLastSyncedAt(Date.now());
      }
    } catch {
      // ignore transient error
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaderboard(false);
  }, [fetchLeaderboard]);

  // Auto-Refresh Leaderboard for PRO (15s) & QUANT (10s)
  useEffect(() => {
    if (!isProOrQuant || !autoRefresh) return;
    const id = setInterval(() => {
      fetchLeaderboard(true);
    }, refreshIntervalMs);
    return () => clearInterval(id);
  }, [isProOrQuant, autoRefresh, refreshIntervalMs, fetchLeaderboard]);

  const selfEntry = entries.find((e) => e.isSelf);
  const myReturnPct =
    state.initialBalance > 0 ? ((state.equity - state.initialBalance) / state.initialBalance) * 100 : 0;

  const handlePublish = async () => {
    setBusyPublish(true);
    try {
      if (alias.trim()) localStorage.setItem('ks_lb_alias', alias.trim());
      const res = await fetch('/api/leaderboard/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: alias.trim() }),
      });
      const json = await res.json();
      if (json.ok) {
        setEntries(json.entries || []);
        setLastSyncedAt(Date.now());
        onNotify(`Published to Global Leaderboard (${fmtPct(json.entry.returnPct)})!`);
      } else {
        onNotify(json.error || 'Failed to publish score.');
      }
    } finally {
      setBusyPublish(false);
    }
  };

  const handleRemove = async () => {
    setBusyPublish(true);
    try {
      const res = await fetch('/api/leaderboard/remove', { method: 'POST' });
      const json = await res.json();
      if (json.ok) {
        setEntries(json.entries || []);
        onNotify('Removed your entry from the Global Leaderboard.');
      }
    } finally {
      setBusyPublish(false);
    }
  };

  const handleAutoPublishClick = () => {
    if (!isProOrQuant) {
      onOpenWallet(
        `Auto-Publish Leaderboard Score requires PRO or QUANT tier (hold >= ${(wallet?.proMin ?? 10000).toLocaleString('en-US')} $${wallet?.tokenSymbol || 'KANDLE'}).`
      );
      return;
    }
    const turningOn = !autoPublish;
    onToggleAutoPublish();
    if (turningOn) {
      handlePublish();
    }
  };

  const handleAutoRefreshClick = () => {
    if (!isProOrQuant) {
      onOpenWallet(
        `Auto-Refresh Leaderboard requires PRO or QUANT tier (hold >= ${(wallet?.proMin ?? 10000).toLocaleString('en-US')} $${wallet?.tokenSymbol || 'KANDLE'}).`
      );
      return;
    }
    onToggleAutoRefresh();
  };

  return (
    <div className="workspace-content" style={{ padding: 10, gap: 10 }}>
      {/* Publish / Sync Bar */}
      <div className="leaderboard-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Trophy size={16} className="amber" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                Global AI Paper Trading Arena
                {isProOrQuant && autoRefresh && (
                  <span className="badge badge-bull" style={{ fontSize: 9.5 }}>
                    <Radio size={9} /> LIVE · {refreshIntervalMs / 1000}s
                  </span>
                )}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                Server-verified $100K paper equity
                {lastSyncedAt ? ` · Synced ${fmtTime(lastSyncedAt)}` : ''}
                {!isProOrQuant && (
                  <>
                    {' · '}
                    <button
                      type="button"
                      onClick={() => onOpenWallet()}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        color: 'var(--cyan)',
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: 10.5,
                      }}
                    >
                      Unlock PRO / QUANT Auto-Sync
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            Your Desk: <strong>{fmtUsd(state.equity)}</strong>{' '}
            <span className={myReturnPct >= 0 ? 'pos' : 'neg'}>({fmtPct(myReturnPct)})</span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <input
            className="input"
            style={{ width: 140 }}
            maxLength={24}
            placeholder="Display name / alias"
            value={alias}
            onChange={(e) => {
              setAlias(e.target.value);
              if (e.target.value.trim()) localStorage.setItem('ks_lb_alias', e.target.value.trim());
            }}
          />
          <button type="button" className="btn btn-primary" disabled={busyPublish} onClick={handlePublish}>
            <Upload size={11} />
            {selfEntry ? 'Update Score' : 'Publish Score'}
          </button>
          <button
            type="button"
            className={`toggle-btn ${isProOrQuant && autoPublish ? 'active' : ''}`}
            onClick={handleAutoPublishClick}
            title={
              isProOrQuant
                ? 'Automatically publish & update your leaderboard score whenever your equity or trades change'
                : 'PRO / QUANT feature — auto-publishes your score in the background'
            }
          >
            {isProOrQuant ? <Zap size={11} /> : <Lock size={10} />}
            Auto-Publish: {isProOrQuant && autoPublish ? 'ON' : isProOrQuant ? 'OFF' : 'PRO'}
          </button>
          <button
            type="button"
            className={`toggle-btn ${isProOrQuant && autoRefresh ? 'active-amber' : ''}`}
            onClick={handleAutoRefreshClick}
            title={
              isProOrQuant
                ? `Automatically refresh rankings every ${refreshIntervalMs / 1000}s`
                : 'PRO / QUANT feature — live auto-refreshing leaderboard rankings'
            }
          >
            {isProOrQuant ? <Radio size={11} /> : <Lock size={10} />}
            Auto-Refresh: {isProOrQuant && autoRefresh ? `${refreshIntervalMs / 1000}s` : isProOrQuant ? 'OFF' : 'PRO'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try {
                const mode = await sharePortfolioCard(state, wallet);
                onNotify(
                  mode === 'copied'
                    ? 'PnL Card downloaded & copied to clipboard!'
                    : 'PnL Card PNG downloaded!'
                );
              } catch {
                onNotify('Failed to generate PnL Card.');
              }
            }}
          >
            <Share2 size={11} /> Share PnL
          </button>
          {selfEntry && (
            <button
              type="button"
              className="btn btn-icon"
              disabled={busyPublish}
              onClick={handleRemove}
              title="Remove my entry from leaderboard"
              aria-label="Remove my entry from leaderboard"
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon"
            disabled={loading}
            onClick={() => fetchLeaderboard(false)}
            title="Refresh leaderboard"
            aria-label="Refresh leaderboard"
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="sub-panel" style={{ flex: 1 }}>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Global paper trading leaderboard">
          <table className="data-table compact-table">
            <thead>
              <tr>
                <th style={{ width: 48 }}>Rank</th>
                <th>Trader</th>
                <th>Tier</th>
                <th className="col-desktop-only">Strategy</th>
                <th className="right col-desktop-only">Equity</th>
                <th className="right">Return</th>
                <th className="right">Win Rate</th>
                <th className="right col-desktop-only">PF</th>
                <th className="right col-desktop-only">Trades</th>
                <th className="right col-desktop-only">Gen</th>
              </tr>
            </thead>
            <tbody>
              {loading && entries.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    Loading Global Leaderboard...
                  </td>
                </tr>
              )}
              {!loading && entries.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    No entries yet — click <strong>Publish Score</strong> above to claim Rank #1!
                  </td>
                </tr>
              )}
              {entries.map((entry, idx) => {
                const rank = idx + 1;
                const tierBadge =
                  entry.tier === 'quant'
                    ? 'badge-cyan'
                    : entry.tier === 'pro'
                    ? 'badge-bull'
                    : 'badge-neutral';
                return (
                  <tr key={entry.id} className={entry.isSelf ? 'lb-self-row' : ''}>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {rank === 1 ? (
                        <span className="amber" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Crown size={12} /> #1
                        </span>
                      ) : rank <= 3 ? (
                        <span className="cyan" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Award size={12} /> #{rank}
                        </span>
                      ) : (
                        `#${rank}`
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700 }}>{entry.displayName}</span>
                        {entry.isSelf && <span className="badge badge-cyan">YOU</span>}
                        {entry.walletShort && (
                          <span className="mono col-desktop-only" style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                            {entry.walletShort}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${tierBadge}`}>{entry.tier.toUpperCase()}</span>
                    </td>
                    <td className="mono col-desktop-only" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      {fmtStrategyShort(entry.activeStrategy)}
                    </td>
                    <td className="right mono col-desktop-only">{fmtUsd(entry.equity)}</td>
                    <td className={`right mono ${entry.returnPct >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700 }}>
                      <div>{fmtPct(entry.returnPct)}</div>
                      <div className="mobile-inline-sub" style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                        {fmtUsd(entry.equity)}
                      </div>
                    </td>
                    <td className="right mono">{entry.winRate.toFixed(1)}%</td>
                    <td className="right mono col-desktop-only">{entry.profitFactor.toFixed(2)}</td>
                    <td className="right mono col-desktop-only">{entry.trades}</td>
                    <td className="right mono violet col-desktop-only">#{entry.generation}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
