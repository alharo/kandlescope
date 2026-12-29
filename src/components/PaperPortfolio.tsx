import { Share2, ShieldAlert, TrendingUp } from 'lucide-react';
import { PaperState, WalletState } from '../types/trading';
import { fmtPct, fmtPrice, fmtStrategyShort, fmtTime, fmtUsd } from '../utils/format';
import { sharePortfolioCard } from '../utils/shareCard';

interface PaperPortfolioProps {
  state: PaperState;
  wallet?: WalletState | null;
  onClosePosition: (id: string) => void;
  onTightenStop: (id: string) => void;
  onNotify?: (msg: string) => void;
}

export function PaperPortfolio({ state, wallet, onClosePosition, onTightenStop, onNotify }: PaperPortfolioProps) {
  const curve = state.equityCurve || [];
  const renderEquitySvg = () => {
    const W = 680;
    const H = 108;
    const PAD = 14;
    const RIGHT_MARGIN = 66;
    const innerW = W - PAD * 2 - RIGHT_MARGIN;
    const innerH = H - PAD * 2;
    const pts =
      curve.length > 1
        ? curve
        : [
            { t: Date.now() - 1000, equity: state.initialBalance, realized: 0 },
            { t: Date.now(), equity: state.equity, realized: state.realizedPnl },
          ];
    const vals = pts.map((p) => p.equity);
    const minV = Math.min(...vals, state.initialBalance) * 0.998;
    const maxV = Math.max(...vals, state.initialBalance) * 1.002;
    const span = Math.max(100, maxV - minV);

    const toX = (i: number) => PAD + (i / Math.max(1, pts.length - 1)) * innerW;
    const toY = (v: number) => PAD + ((maxV - v) / span) * innerH;

    const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.equity).toFixed(1)}`).join(' ');
    const area = `${line} L ${toX(pts.length - 1).toFixed(1)} ${H - PAD} L ${PAD} ${H - PAD} Z`;
    const baseY = toY(state.initialBalance);
    const isUp = state.equity >= state.initialBalance;
    const color = isUp ? '#10B981' : '#EF4444';
    const labelX = W - RIGHT_MARGIN - 4;
    const showBaseLabel = Math.abs(baseY - (PAD + 4)) > 16 && Math.abs(baseY - (H - PAD)) > 16;

    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', maxHeight: 104 }}>
        <defs>
          <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="6" fill="#0a0e15" />
        <line x1={PAD} y1={baseY} x2={PAD + innerW} y2={baseY} stroke="#475569" strokeWidth="1" strokeDasharray="4 4" />
        {showBaseLabel && (
          <text x={labelX} y={baseY + 3} fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
            $100K
          </text>
        )}
        <text x={labelX} y={PAD + 6} fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
          {fmtUsd(maxV).replace(/\.\d+$/, '')}
        </text>
        <text x={labelX} y={H - PAD + 2} fill="#94A3B8" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
          {fmtUsd(minV).replace(/\.\d+$/, '')}
        </text>
        <path d={area} fill="url(#eqFill)" />
        <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={toX(pts.length - 1)} cy={toY(pts[pts.length - 1].equity)} r="4" fill={color} stroke="#080b10" strokeWidth="1.5" />
      </svg>
    );
  };

  return (
    <div className="portfolio-split">
      {/* Left Column: Equity Curve + Open Positions */}
      <div className="portfolio-left">
        <div className="sub-panel" style={{ flex: '0 0 auto' }}>
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <TrendingUp size={13} className="pos" />
              Live Equity Curve
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                Start {fmtUsd(state.initialBalance)} · Return{' '}
                <strong className={state.equity >= state.initialBalance ? 'pos' : 'neg'}>
                  {fmtPct(((state.equity - state.initialBalance) / state.initialBalance) * 100)}
                </strong>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                title="Download & copy shareable PnL Card PNG"
                onClick={async () => {
                  try {
                    const mode = await sharePortfolioCard(state, wallet);
                    onNotify?.(
                      mode === 'copied'
                        ? 'Portfolio PnL Card downloaded & copied to clipboard!'
                        : 'Portfolio PnL Card PNG downloaded!'
                    );
                  } catch {
                    onNotify?.('Failed to generate PnL Card.');
                  }
                }}
              >
                <Share2 size={11} /> Share PnL
              </button>
            </div>
          </div>
          <div style={{ padding: 6 }}>{renderEquitySvg()}</div>
        </div>

        <div className="sub-panel" style={{ flex: 1 }}>
          <div className="sub-head">
            <span>Open Positions ({state.openPositions.length})</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 500 }}>
              TSL arms at +{state.activeParams.trailingArmPct}%
            </span>
          </div>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Open positions">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Pair</th>
                  <th className="col-sm-hide">Side</th>
                  <th className="right">Entry / Live</th>
                  <th className="col-desktop-only">SL → TP</th>
                  <th className="right">Unrealized</th>
                  <th className="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {state.openPositions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="empty-state">
                      No open positions right now.
                    </td>
                  </tr>
                )}
                {state.openPositions.map((p) => {
                  const span = Math.abs(p.takeProfit - p.stopLoss) || p.entryPrice * 0.04;
                  const progress =
                    p.side === 'LONG'
                      ? ((p.currentPrice - p.stopLoss) / span) * 100
                      : ((p.stopLoss - p.currentPrice) / span) * 100;
                  const clamped = Math.max(4, Math.min(96, progress));

                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="mono" style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                          {p.name.replace(/USDT$/, '')}
                          <span className={`badge mobile-inline-badge ${p.side === 'LONG' ? 'badge-bull' : 'badge-bear'}`}>
                            {p.side === 'LONG' ? 'L' : 'S'}
                          </span>
                        </div>
                        <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{fmtStrategyShort(p.leadStrategy || p.strategy)}</div>
                      </td>
                      <td className="col-sm-hide">
                        <span className={`badge ${p.side === 'LONG' ? 'badge-bull' : 'badge-bear'}`}>{p.side}</span>
                      </td>
                      <td className="right mono">
                        <div>${fmtPrice(p.currentPrice)}</div>
                        <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>in ${fmtPrice(p.entryPrice)}</div>
                      </td>
                      <td className="col-desktop-only">
                        <div className="sltp-track" style={{ width: 64 }} title={`SL $${fmtPrice(p.stopLoss)} → TP $${fmtPrice(p.takeProfit)}`}>
                          <div className="sltp-fill" style={{ width: `${clamped}%`, background: clamped >= 50 ? '#10B981' : '#EF4444' }} />
                        </div>
                      </td>
                      <td className={`right mono ${p.unrealizedPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700 }}>
                        <div>{fmtUsd(p.unrealizedPnl, true)}</div>
                        <div style={{ fontSize: 9.5 }}>{fmtPct(p.unrealizedPnlPct)}</div>
                      </td>
                      <td className="right">
                        <div style={{ display: 'inline-flex', gap: 3 }}>
                          <button type="button" className="btn btn-sm btn-amber" onClick={() => onTightenStop(p.id)} aria-label={`Tighten trailing stop for ${p.name}`}>
                            <ShieldAlert size={10} />
                          </button>
                          <button type="button" className="btn btn-sm btn-bear" onClick={() => onClosePosition(p.id)}>
                            Close
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right Column: Closed Trades Journal */}
      <div className="sub-panel">
        <div className="sub-head">
          <span>Closed Trades Journal ({state.closedTrades.length})</span>
          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
            Realized: <strong className={state.realizedPnl >= 0 ? 'pos' : 'neg'}>{fmtUsd(state.realizedPnl, true)}</strong>
          </span>
        </div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Closed trades journal">
          <table className="data-table compact-table">
            <thead>
              <tr>
                <th>Pair</th>
                <th className="col-sm-hide">Side</th>
                <th className="col-desktop-only">Agent</th>
                <th>Exit</th>
                <th className="right col-desktop-only">MFE/MAE</th>
                <th className="right">Net PnL</th>
              </tr>
            </thead>
            <tbody>
              {state.closedTrades.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty-state">
                    No closed trades yet. Run Walk-Forward Sim in Learning Lab or wait for live exits.
                  </td>
                </tr>
              )}
              {state.closedTrades.slice(0, 50).map((t) => {
                const shortExit =
                  t.exitReason === 'TAKE_PROFIT'
                    ? 'TP'
                    : t.exitReason === 'TRAILING_STOP'
                    ? 'TSL'
                    : t.exitReason === 'STOP_LOSS'
                    ? 'SL'
                    : 'EXIT';
                return (
                  <tr key={t.id}>
                    <td>
                      <div className="mono" style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                        {t.name.replace(/USDT$/, '')}
                        <span className={`badge mobile-inline-badge ${t.side === 'LONG' ? 'badge-bull' : 'badge-bear'}`}>
                          {t.side === 'LONG' ? 'L' : 'S'}
                        </span>
                        {t.simulated && <span className="badge badge-violet" style={{ fontSize: 8, padding: '0px 4px' }}>WF</span>}
                      </div>
                      <div className="mono" style={{ fontSize: 9, color: 'var(--text-muted)' }}>{fmtTime(t.closedAt)}</div>
                    </td>
                    <td className="col-sm-hide">
                      <span className={`badge ${t.side === 'LONG' ? 'badge-bull' : 'badge-bear'}`}>{t.side}</span>
                    </td>
                    <td className="col-desktop-only">
                      <span className="badge badge-cyan">{fmtStrategyShort(t.leadStrategy || t.strategy)}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          t.exitReason === 'TAKE_PROFIT'
                            ? 'badge-bull'
                            : t.exitReason === 'TRAILING_STOP'
                            ? 'badge-amber'
                            : t.exitReason === 'STOP_LOSS'
                            ? 'badge-bear'
                            : 'badge-neutral'
                        }`}
                        title={t.exitReason.replace('_', ' ')}
                      >
                        {shortExit}
                      </span>
                    </td>
                    <td className="right mono col-desktop-only" style={{ fontSize: 9.5 }}>
                      <span className="pos">{fmtPct(t.mfePct)}</span>/<span className="neg">{fmtPct(t.maePct)}</span>
                    </td>
                    <td className={`right mono ${t.pnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700 }}>
                      <div>{fmtUsd(t.pnl, true)}</div>
                      <div style={{ fontSize: 9.5 }}>{fmtPct(t.pnlPct)}</div>
                    </td>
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
