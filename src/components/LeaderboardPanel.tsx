import { useEffect, useState } from 'react';
import { Award, Crown, RefreshCw, Share2, Trash2, Trophy, Upload } from 'lucide-react';
import { LeaderboardEntry, PaperState, WalletState } from '../types/trading';
import { fmtPct, fmtStrategyShort, fmtUsd } from '../utils/format';
import { sharePortfolioCard } from '../utils/shareCard';

interface LeaderboardPanelProps {
  state: PaperState;
  wallet: WalletState | null;
  onOpenWallet: () => void;
  onNotify: (msg: string) => void;
}

export function LeaderboardPanel({ state, wallet, onOpenWallet, onNotify }: LeaderboardPanelProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPublish, setBusyPublish] = useState(false);
  const [alias, setAlias] = useState<string>(() => localStorage.getItem('ks_lb_alias') || '');

  const fetchLeaderboard = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/leaderboard');
      if (res.ok) {
        const json = await res.json();
        setEntries(json.entries || []);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard();
  }, []);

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

  return (
    <div className="workspace-content" style={{ padding: 10, gap: 10 }}>
      {/* Publish / Sync Bar */}
      <div className="leaderboard-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Trophy size={16} className="amber" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 12.5 }}>Global AI Paper Trading Arena</div>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                Server-verified $100K paper equity · Connect wallet for{' '}
                <button
                  type="button"
                  onClick={onOpenWallet}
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
                  PRO / QUANT $KANDLE badge
                </button>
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
            style={{ width: 148 }}
            maxLength={24}
            placeholder="Display name / alias"
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
          />
          <button type="button" className="btn btn-primary" disabled={busyPublish} onClick={handlePublish}>
            <Upload size={11} />
            {selfEntry ? 'Update Score' : 'Publish Score'}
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
            onClick={fetchLeaderboard}
            title="Refresh leaderboard"
            aria-label="Refresh leaderboard"
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Leaderboard Table */}
      <div className="sub-panel" style={{ flex: 1 }}>
        <div className="table-wrap">
          <table className="data-table compact-table">
            <thead>
              <tr>
                <th style={{ width: 48 }}>Rank</th>
                <th>Trader</th>
                <th>Tier</th>
                <th>Strategy</th>
                <th className="right">Equity</th>
                <th className="right">Return</th>
                <th className="right">Win Rate</th>
                <th className="right">PF</th>
                <th className="right">Trades</th>
                <th className="right">Gen</th>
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700 }}>{entry.displayName}</span>
                        {entry.isSelf && <span className="badge badge-cyan">YOU</span>}
                        {entry.walletShort && (
                          <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                            {entry.walletShort}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${tierBadge}`}>{entry.tier.toUpperCase()}</span>
                    </td>
                    <td className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      {fmtStrategyShort(entry.activeStrategy)}
                    </td>
                    <td className="right mono">{fmtUsd(entry.equity)}</td>
                    <td className={`right mono ${entry.returnPct >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700 }}>
                      {fmtPct(entry.returnPct)}
                    </td>
                    <td className="right mono">{entry.winRate.toFixed(1)}%</td>
                    <td className="right mono">{entry.profitFactor.toFixed(2)}</td>
                    <td className="right mono">{entry.trades}</td>
                    <td className="right mono violet">#{entry.generation}</td>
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
