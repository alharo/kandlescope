import { Brain, FlaskConical, Lock, ShieldCheck, SlidersHorizontal, Trophy, Zap } from 'lucide-react';
import { PaperState, WalletState } from '../types/trading';
import { fmtPct, fmtStrategyShort, fmtTime, fmtUsd, toEnglishText } from '../utils/format';

interface LearningLabProps {
  state: PaperState;
  wallet: WalletState | null;
  busyLearn: boolean;
  busySim: boolean;
  onLearnApply: () => void;
  onSimulate: () => void;
  onTightenStop: (id: string) => void;
  onClosePosition: (id: string) => void;
  onOpenSettings: () => void;
  onOpenWallet: (msg?: string) => void;
}

export function LearningLab({
  state,
  wallet,
  busyLearn,
  busySim,
  onLearnApply,
  onSimulate,
  onTightenStop,
  onClosePosition,
  onOpenSettings,
  onOpenWallet,
}: LearningLabProps) {
  const analytics = state.analytics;
  const leaderboard = analytics?.strategyLeaderboard || [];
  const ongoing = analytics?.ongoingDiagnostics || [];
  const gens = state.generations || [];
  const params = state.activeParams;

  const gateActive = wallet ? wallet.gateMode !== 'off' : false;
  const maxRuns = wallet?.entitlements?.maxWalkForwardRunsPerDay ?? 2;
  const usedRuns = wallet?.walkForwardRunsToday ?? 0;
  const isUnlimited = maxRuns >= 9999;
  const simQuotaReached = gateActive && !isUnlimited && usedRuns >= maxRuns;
  const learnApplyLocked = gateActive && wallet?.tier !== 'pro' && wallet?.tier !== 'quant';

  return (
    <div className="learn-split">
      {/* Left Column: Active Params + Leaderboard + Attribution */}
      <div className="learn-col">
        <div className="sub-panel" style={{ flex: '0 0 auto' }}>
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
              <Brain size={13} className="violet" />
              Active Learned Parameters
              {gateActive && wallet && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '1px 6px', fontSize: 9.5, marginLeft: 4 }}
                  onClick={() => onOpenWallet()}
                  title="Daily Walk-Forward Simulation quota based on your $KANDLE tier"
                >
                  {simQuotaReached && <Lock size={9} />}
                  {isUnlimited ? 'QUANT · Unlimited WF' : `${usedRuns}/${maxRuns} WF today (${wallet.tier.toUpperCase()})`}
                </button>
              )}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-sm" onClick={onOpenSettings} title="Configure Trading AI settings">
                <SlidersHorizontal size={11} />
                Settings
              </button>
              <button
                type="button"
                className="btn btn-sm btn-amber"
                disabled={busySim || busyLearn}
                onClick={simQuotaReached ? () => onOpenWallet() : onSimulate}
                title={simQuotaReached ? 'Daily Walk-Forward limit reached — connect wallet with $KANDLE to unlock' : 'Run walk-forward simulation'}
              >
                {simQuotaReached ? <Lock size={11} /> : <FlaskConical size={11} className={busySim ? 'spin' : ''} />}
                {busySim ? 'Simulating...' : simQuotaReached ? 'Unlock More Sims' : 'Walk-Forward Sim'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${learnApplyLocked ? '' : 'btn-primary'}`}
                disabled={busyLearn || busySim}
                onClick={
                  learnApplyLocked
                    ? () =>
                        onOpenWallet(
                          `Analyze & Apply Best requires PRO or QUANT tier (hold >= ${(wallet?.proMin ?? 10000).toLocaleString('en-US')} $${wallet?.tokenSymbol || 'KANDLE'}). Connect your wallet to unlock.`
                        )
                    : onLearnApply
                }
                title={
                  learnApplyLocked
                    ? 'PRO / QUANT feature — connect wallet with $KANDLE to unlock Analyze & Apply Best'
                    : 'Analyze trade history and apply best learned parameters'
                }
              >
                {learnApplyLocked ? <Lock size={11} /> : <Zap size={11} className={busyLearn ? 'spin' : ''} />}
                {busyLearn ? 'Analyzing...' : learnApplyLocked ? 'Analyze & Apply (PRO)' : 'Analyze & Apply Best'}
              </button>
            </div>
          </div>
          <div style={{ padding: '4px 6px' }}>
            <div className="params-strip">
              {[
                { label: 'Min ADX', val: `${params.minAdx}` },
                { label: 'RSI Ceiling', val: `${params.rsiBuyCeiling}` },
                { label: 'Min Conv.', val: `${params.minConviction}%` },
                { label: 'TP / SL', val: `${params.tpPct}/${params.slPct}%` },
                { label: 'TSL Arm/Off', val: `${params.trailingArmPct}/${params.trailingOffsetPct}%` },
                { label: 'Risk/Trade', val: `${params.riskPerTradePct}%` },
              ].map((item) => (
                <div key={item.label} className="kpi-cell" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 0, padding: '2px 7px' }}>
                  <span className="kpi-label" style={{ fontSize: 9.5 }}>{item.label}</span>
                  <span className="kpi-val cyan" style={{ fontSize: 11 }}>{item.val}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="sub-panel" style={{ flex: '1 1 auto' }}>
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Trophy size={13} className="amber" />
              GitHub Strategy Leaderboard
            </span>
            <span className="badge badge-violet">Lead: {fmtStrategyShort(analytics.bestStrategyId)}</span>
          </div>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="GitHub strategy leaderboard">
            <table className="data-table compact-table">
              <thead>
                <tr>
                  <th>Agent <span className="col-desktop-only">/ GitHub Repo</span></th>
                  <th className="right">Trades</th>
                  <th className="right">WR</th>
                  <th className="right col-desktop-only">PF</th>
                  <th className="right col-desktop-only">Exp.</th>
                  <th className="right">Net PnL</th>
                  <th className="col-sm-hide">Weight</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((st, idx) => (
                  <tr key={st.id}>
                    <td style={{ padding: '3px 6px' }}>
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 10.5, lineHeight: 1.2 }}>
                        {idx === 0 && st.totalTrades > 0 ? '★ ' : ''}
                        {st.name}
                      </div>
                      <div className="mono col-desktop-only" style={{ fontSize: 9, color: 'var(--text-muted)', lineHeight: 1.15 }}>{st.repo}</div>
                      <div className="mono mobile-inline-sub" style={{ color: 'var(--text-muted)' }}>Wt {st.weight.toFixed(0)}%</div>
                    </td>
                    <td className="right mono">{st.totalTrades}</td>
                    <td className={`right mono ${st.winRate >= 50 ? 'pos' : st.totalTrades > 0 ? 'amber' : ''}`}>
                      {st.winRate.toFixed(1)}%
                    </td>
                    <td className={`right mono col-desktop-only ${st.profitFactor >= 1.3 ? 'pos' : st.totalTrades > 0 ? 'amber' : ''}`}>
                      {st.profitFactor.toFixed(2)}
                    </td>
                    <td className={`right mono col-desktop-only ${st.expectancyPct >= 0 ? 'pos' : 'neg'}`}>
                      {fmtPct(st.expectancyPct)}
                    </td>
                    <td className={`right mono ${st.totalPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700 }}>
                      {fmtUsd(st.totalPnl, true)}
                    </td>
                    <td className="col-sm-hide" style={{ minWidth: 90 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <div className="bar-track" style={{ flex: 1 }}>
                          <div className="bar-fill" style={{ width: `${Math.min(100, st.weight * 1.4)}%`, background: st.color }} />
                        </div>
                        <span className="mono" style={{ fontSize: 10, width: 30, textAlign: 'right' }}>
                          {st.weight.toFixed(0)}%
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="attr-mini-grid">
          <div className="sub-panel">
            <div className="sub-head" style={{ padding: '3px 8px' }}><span>RSI Entry Attribution</span></div>
            <div style={{ padding: '4px 8px' }}>
              {analytics.rsiAttribution.map((b) => (
                <div key={b.label} className="bar-row">
                  <span className="mono" style={{ fontWeight: 700 }}>RSI {b.label}</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.max(b.trades ? 8 : 0, b.winRate)}%`,
                        background: b.winRate >= 55 ? '#10B981' : b.winRate >= 40 ? '#F59E0B' : '#EF4444',
                      }}
                    />
                  </div>
                  <span className="mono" style={{ textAlign: 'right', fontSize: 10, color: 'var(--text-secondary)' }}>
                    {b.trades}t · {b.winRate.toFixed(0)}% · <strong className={b.avgPnlPct >= 0 ? 'pos' : 'neg'}>{fmtPct(b.avgPnlPct)}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="sub-panel">
            <div className="sub-head" style={{ padding: '3px 8px' }}><span>ADX 1h Regime Attribution</span></div>
            <div style={{ padding: '4px 8px' }}>
              {analytics.adxAttribution.map((b) => (
                <div key={b.label} className="bar-row">
                  <span className="mono" style={{ fontWeight: 700 }}>ADX {b.label}</span>
                  <div className="bar-track">
                    <div
                      className="bar-fill"
                      style={{
                        width: `${Math.max(b.trades ? 8 : 0, b.winRate)}%`,
                        background: b.winRate >= 55 ? '#06B6D4' : b.winRate >= 40 ? '#F59E0B' : '#EF4444',
                      }}
                    />
                  </div>
                  <span className="mono" style={{ textAlign: 'right', fontSize: 10, color: 'var(--text-secondary)' }}>
                    {b.trades}t · {b.winRate.toFixed(0)}% · <strong className={b.avgPnlPct >= 0 ? 'pos' : 'neg'}>{fmtPct(b.avgPnlPct)}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Ongoing Diagnostics + Generation Timeline */}
      <div className="learn-col">
        <div className="sub-panel diag-panel">
          <div className="sub-head">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ShieldCheck size={13} className="cyan" />
              Ongoing Trade Diagnostics ({ongoing.length})
            </span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 500 }}>MFE give-back &amp; drift</span>
          </div>
          <div className="scroll-pane" style={{ padding: 6, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {ongoing.length === 0 ? (
              <div className="empty-state">No active trades to diagnose.</div>
            ) : (
              ongoing.map((d) => {
                const badgeClass =
                  d.severity === 'danger' ? 'badge-bear' : d.severity === 'warn' ? 'badge-amber' : d.severity === 'info' ? 'badge-cyan' : 'badge-bull';
                return (
                  <div key={d.positionId} className="gen-item" style={{ padding: '5px 8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <strong className="mono" style={{ fontSize: 11 }}>{d.name}</strong>
                        <span className={`badge ${badgeClass}`}>{d.action.replace(/_/g, ' ')}</span>
                      </div>
                      <span className={`mono ${d.unrealizedPnlPct >= 0 ? 'pos' : 'neg'}`} style={{ fontWeight: 700, fontSize: 10.5 }}>
                        {fmtPct(d.unrealizedPnlPct)} · MFE {fmtPct(d.mfePct)}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 3 }}>
                      <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{toEnglishText(d.message)}</span>
                      {(d.action === 'TIGHTEN_TSL' || d.action === 'MOVE_SL_BREAKEVEN' || d.action === 'EXIT_DECAY') && (
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button type="button" className="btn btn-sm btn-amber" onClick={() => onTightenStop(d.positionId)}>
                            Tighten TSL
                          </button>
                          {d.action === 'EXIT_DECAY' && (
                            <button type="button" className="btn btn-sm btn-bear" onClick={() => onClosePosition(d.positionId)}>
                              Exit
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="sub-panel" style={{ flex: 1 }}>
          <div className="sub-head">
            <span>Self-Learning Generations ({gens.length})</span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              Avg MFE <strong className="pos">+{analytics.avgMfeWin}%</strong> · Give-back <strong className="amber">-{analytics.avgGiveBack}%</strong>
            </span>
          </div>
          <div className="scroll-pane" style={{ padding: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {gens.length === 0 ? (
              <div className="empty-state">
                No learning cycles yet. Click <strong>Walk-Forward Sim</strong> or <strong>Analyze &amp; Apply Best</strong> to create Gen #1.
              </div>
            ) : (
              gens.slice(0, 10).map((g) => (
                <div key={g.generation} className="gen-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className="badge badge-violet">GEN #{g.generation}</span>
                      <strong style={{ fontSize: 11 }}>{g.bestStrategyName}</strong>
                    </div>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      {fmtTime(g.createdAt)} · WR {g.winRateAtLearn}% · PF {g.profitFactorAtLearn}
                    </span>
                  </div>
                  {g.findings.length > 0 && (
                    <ul className="arg-list" style={{ marginTop: 4 }}>
                      {g.findings.slice(0, 2).map((f, i) => <li key={i} style={{ color: 'var(--text-primary)' }}>{toEnglishText(f)}</li>)}
                    </ul>
                  )}
                  {g.changes.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                      {g.changes.slice(0, 3).map((c, i) => (
                        <span key={i} className="badge badge-cyan" style={{ fontWeight: 500, whiteSpace: 'normal', textAlign: 'left', fontSize: 9.5 }}>
                          {toEnglishText(c)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
