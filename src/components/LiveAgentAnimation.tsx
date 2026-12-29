import { useEffect, useState } from 'react';
import { Bot, Share2, ShieldCheck, Swords } from 'lucide-react';
import { AgentEvaluation } from '../types/trading';
import { fmtPrice, fmtStrategyShort, fmtUsd, toEnglishText } from '../utils/format';
import { shareSignalCard } from '../utils/shareCard';

interface LiveAgentAnimationProps {
  snapshots: AgentEvaluation[];
  totalScreened: number;
  tickCount: number;
  onSelectCoinTicker: (ticker: string) => void;
  onNotify?: (msg: string) => void;
}

function getVerdictColor(ev?: AgentEvaluation): string {
  if (!ev) return '#06B6D4';
  if (ev.verdict === 'APPROVE_LONG') return '#10B981';
  if (ev.verdict === 'APPROVE_SHORT') return '#EF4444';
  if (ev.verdict === 'REJECT') return '#F59E0B';
  return '#64748B';
}

export function LiveAgentAnimation({
  snapshots,
  totalScreened,
  tickCount,
  onSelectCoinTicker,
  onNotify,
}: LiveAgentAnimationProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || snapshots.length <= 1) return;
    const id = setInterval(() => {
      setSelectedIdx((i) => (i + 1) % snapshots.length);
    }, 4200);
    return () => clearInterval(id);
  }, [paused, snapshots.length]);

  const activeIdx = Math.min(selectedIdx, Math.max(0, snapshots.length - 1));
  const active = snapshots[activeIdx];
  const packetColor = getVerdictColor(active);
  const bullPct = active
    ? Math.round((active.debate.bullScore / Math.max(1, active.debate.bullScore + active.debate.bearScore)) * 100)
    : 50;

  return (
    <section className="panel">
      <div className="panel-head pipeline-head">
        <h2 className="panel-title">
          <Bot size={14} className="cyan" />
          <span>Live Multi-Agent Pipeline</span>
          {active && (
            <span
              className={`badge ${
                active.verdict === 'APPROVE_LONG'
                  ? 'badge-bull'
                  : active.verdict === 'APPROVE_SHORT'
                  ? 'badge-bear'
                  : active.verdict === 'REJECT'
                  ? 'badge-amber'
                  : 'badge-neutral'
              }`}
            >
              {active.name} · {active.verdict.replace('_', ' ')}
            </span>
          )}
        </h2>
        <div className="pipeline-head-meta">
          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            <span>Cycle #{tickCount}</span>
            <span className="pipeline-pairs-meta"> · {totalScreened.toLocaleString('en-US')} pairs</span>
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setPaused((p) => !p)}>
            {paused ? 'Auto-Cycle' : 'Pause'}
          </button>
        </div>
      </div>

      <div className="panel-body">
        <div className="pipeline-svg-wrap">
          <svg
            viewBox="0 0 820 124"
            width="100%"
            style={{ display: 'block', maxHeight: 112 }}
            role="img"
            aria-label="Real-time multi-agent data flow from TradingView Screener to paper trade execution"
          >
            <defs>
              <linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.8" />
                <stop offset="50%" stopColor={packetColor} stopOpacity="0.95" />
                <stop offset="100%" stopColor={packetColor} stopOpacity="0.7" />
              </linearGradient>
              <filter id="glowPacket" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="2.6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Connecting Bezier Paths */}
            <path d="M 132 62 C 164 62, 164 23, 196 23" fill="none" stroke="rgba(6,182,212,0.35)" strokeWidth="1.5" className="flow-dash" />
            <path d="M 132 62 C 164 62, 164 49, 196 49" fill="none" stroke="rgba(16,185,129,0.35)" strokeWidth="1.5" className="flow-dash" />
            <path d="M 132 62 C 164 62, 164 75, 196 75" fill="none" stroke="rgba(245,158,11,0.35)" strokeWidth="1.5" className="flow-dash" />
            <path d="M 132 62 C 164 62, 164 101, 196 101" fill="none" stroke="rgba(167,139,250,0.35)" strokeWidth="1.5" className="flow-dash" />

            <path d="M 332 23 C 364 23, 364 62, 396 62" fill="none" stroke="url(#edgeGrad)" strokeWidth="1.6" className="flow-dash" />
            <path d="M 332 49 C 364 49, 364 62, 396 62" fill="none" stroke="url(#edgeGrad)" strokeWidth="1.6" className="flow-dash" />
            <path d="M 332 75 C 364 75, 364 62, 396 62" fill="none" stroke="url(#edgeGrad)" strokeWidth="1.6" className="flow-dash" />
            <path d="M 332 101 C 364 101, 364 62, 396 62" fill="none" stroke="url(#edgeGrad)" strokeWidth="1.6" className="flow-dash" />
            <path d="M 528 62 L 568 62" fill="none" stroke={packetColor} strokeWidth="2.1" className="flow-dash" />
            <path d="M 676 62 L 710 62" fill="none" stroke={packetColor} strokeWidth="2.1" className="flow-dash" />

            {/* Animated Glowing Data Packets */}
            <circle r="4" fill="#06B6D4" filter="url(#glowPacket)">
              <animateMotion dur="2.0s" repeatCount="indefinite" path="M 132 62 C 164 62, 164 23, 196 23" />
            </circle>
            <circle r="3.6" fill="#10B981" filter="url(#glowPacket)">
              <animateMotion dur="2.3s" begin="0.4s" repeatCount="indefinite" path="M 132 62 C 164 62, 164 49, 196 49" />
            </circle>
            <circle r="3.6" fill="#F59E0B" filter="url(#glowPacket)">
              <animateMotion dur="2.1s" begin="0.8s" repeatCount="indefinite" path="M 132 62 C 164 62, 164 75, 196 75" />
            </circle>
            <circle r="3.6" fill="#A78BFA" filter="url(#glowPacket)">
              <animateMotion dur="2.4s" begin="0.2s" repeatCount="indefinite" path="M 132 62 C 164 62, 164 101, 196 101" />
            </circle>
            <circle r="4.2" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="1.8s" repeatCount="indefinite" path="M 332 23 C 364 23, 364 62, 396 62" />
            </circle>
            <circle r="3.8" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="2.0s" begin="0.45s" repeatCount="indefinite" path="M 332 49 C 364 49, 364 62, 396 62" />
            </circle>
            <circle r="3.8" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="2.1s" begin="1.1s" repeatCount="indefinite" path="M 332 75 C 364 75, 364 62, 396 62" />
            </circle>
            <circle r="4.2" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="1.9s" begin="0.8s" repeatCount="indefinite" path="M 332 101 C 364 101, 364 62, 396 62" />
            </circle>
            <circle r="5" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="1.3s" repeatCount="indefinite" path="M 528 62 L 568 62" />
            </circle>
            <circle r="5" fill={packetColor} filter="url(#glowPacket)">
              <animateMotion dur="1.1s" begin="0.3s" repeatCount="indefinite" path="M 676 62 L 710 62" />
            </circle>

            {/* Stage 1: TV Screener */}
            <g transform="translate(10, 31)">
              <rect width="122" height="62" rx="9" fill="#121926" stroke="#06B6D4" strokeWidth="1.4" />
              <circle cx="17" cy="17" r="4" fill="#06B6D4" className="live-node-pulse" />
              <circle cx="17" cy="17" r="3.2" fill="#06B6D4" />
              <text x="27" y="20" fill="#E5EDF5" fontSize="11" fontWeight="700">TV Screener</text>
              <text x="13" y="38" fill="#9FB0C4" fontSize="10" fontFamily="JetBrains Mono, monospace">
                {active ? active.name : 'SCANNING...'}
              </text>
              <text x="13" y="51" fill="#06B6D4" fontSize="10" fontFamily="JetBrains Mono, monospace">
                {active ? `$${fmtPrice(active.price)}` : `${totalScreened} pairs`}
              </text>
            </g>

            {/* Stage 2: 4 Parallel Analysts */}
            {[
              { y: 12, label: 'Technical', val: active?.analysts.technical ?? 50, color: '#06B6D4' },
              { y: 38, label: 'Flow / MACD', val: active?.analysts.flow ?? 50, color: '#10B981' },
              { y: 64, label: 'Volatility', val: active?.analysts.volatility ?? 50, color: '#F59E0B' },
              { y: 90, label: 'TV Sentiment', val: active?.analysts.sentiment ?? 50, color: '#A78BFA' },
            ].map((node) => (
              <g key={node.label} transform={`translate(196, ${node.y})`}>
                <rect width="136" height="22" rx="5" fill="#121926" stroke="#253349" strokeWidth="1.1" />
                <rect x="2" y="2" width={Math.max(4, Math.round((node.val / 100) * 132))} height="18" rx="4" fill={node.color} opacity="0.16" />
                <text x="8" y="14.5" fill="#DCE6F2" fontSize="10" fontWeight="600">{node.label}</text>
                <text x="127" y="14.5" textAnchor="end" fill={node.color} fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  {node.val}
                </text>
              </g>
            ))}

            {/* Stage 3: Bull vs Bear Debate */}
            <g transform="translate(396, 28)">
              <rect width="132" height="68" rx="9" fill="#121926" stroke={packetColor} strokeWidth="1.5" />
              <text x="66" y="17" textAnchor="middle" fill="#E5EDF5" fontSize="10.5" fontWeight="700">Bull vs Bear</text>
              <text x="20" y="38" fill="#10B981" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {active?.debate.bullScore ?? '--'}
              </text>
              <text x="66" y="37" textAnchor="middle" fill="#6E8199" fontSize="9.5">vs</text>
              <text x="112" y="38" textAnchor="end" fill="#EF4444" fontSize="14" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {active?.debate.bearScore ?? '--'}
              </text>
              <rect x="14" y="46" width="104" height="6" rx="3" fill="#EF4444" opacity="0.45" />
              <rect x="14" y="46" width={Math.max(6, Math.round((bullPct / 100) * 104))} height="6" rx="3" fill="#10B981" />
              <text x="66" y="62" textAnchor="middle" fill="#9FB0C4" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                Edge: {active?.debate.edge ?? 0} pts
              </text>
            </g>

            {/* Stage 4: Risk Gate */}
            <g transform="translate(568, 31)">
              <rect width="108" height="62" rx="9" fill="#121926" stroke="#2D3C54" strokeWidth="1.4" />
              <text x="54" y="19" textAnchor="middle" fill="#E5EDF5" fontSize="10.5" fontWeight="700">Risk Gate</text>
              <text
                x="54"
                y="37"
                textAnchor="middle"
                fill={active?.approved ? '#10B981' : '#F59E0B'}
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {active ? `${active.riskChecks.filter((c) => c.ok).length}/${active.riskChecks.length} PASS` : '-'}
              </text>
              <text x="54" y="51" textAnchor="middle" fill="#9FB0C4" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                R:R {active?.trader.rrRatio ?? '-'}x
              </text>
            </g>

            {/* Stage 5: Fund Manager */}
            <g transform="translate(710, 31)">
              <rect
                width="100"
                height="62"
                rx="9"
                fill={active?.approved ? 'rgba(16,185,129,0.1)' : '#121926'}
                stroke={packetColor}
                strokeWidth="1.6"
              />
              <circle cx="50" cy="17" r="9" fill={packetColor} opacity="0.2" className="live-node-pulse" />
              <text x="50" y="20" textAnchor="middle" fill="#E5EDF5" fontSize="10.5" fontWeight="700">Fund Mgr</text>
              <text
                x="50"
                y="38"
                textAnchor="middle"
                fill={packetColor}
                fontSize="11"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {active ? active.verdict.replace('APPROVE_', '') : 'WAIT'}
              </text>
              <text x="50" y="52" textAnchor="middle" fill="#9FB0C4" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                {active?.leadStrategy ? fmtStrategyShort(active.leadStrategy) : '-'}
              </text>
            </g>
          </svg>
        </div>

        {/* Mobile-Friendly Pipeline Summary Card (replaces cramped SVG on <= 768px) */}
        {active && (
          <div className="pipeline-mobile-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {active.name}{' '}
                  <span style={{ color: 'var(--cyan)', fontSize: 12 }}>${fmtPrice(active.price)}</span>
                </div>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {fmtStrategyShort(active.leadStrategy)} · R:R {active.trader.rrRatio}x
                </div>
              </div>
              <span
                className={`badge ${active.approved ? 'badge-bull' : 'badge-amber'}`}
                style={{ fontSize: 10.5 }}
              >
                {active.riskChecks.filter((c) => c.ok).length}/{active.riskChecks.length} PASS
              </span>
            </div>
            <div className="pipeline-mobile-analysts">
              {[
                { label: 'Technical', val: active.analysts.technical, color: '#06B6D4' },
                { label: 'Flow / MACD', val: active.analysts.flow, color: '#10B981' },
                { label: 'Volatility', val: active.analysts.volatility, color: '#F59E0B' },
                { label: 'TV Sentiment', val: active.analysts.sentiment, color: '#A78BFA' },
              ].map((item) => (
                <div key={item.label} className="pipeline-mobile-analyst">
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{item.label}</span>
                    <span className="mono" style={{ color: item.color, fontWeight: 700 }}>{item.val}</span>
                  </div>
                  <div className="gauge-bar-track">
                    <div
                      className="gauge-bar-fill"
                      style={{ width: `${item.val}%`, background: item.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Ticker Chips */}
        {snapshots.length > 0 && (
          <div className="ticker-chips">
            {snapshots.map((s, idx) => (
              <button
                key={s.ticker}
                type="button"
                className={`ticker-chip ${idx === activeIdx ? 'active' : ''}`}
                onClick={() => {
                  setSelectedIdx(idx);
                  setPaused(true);
                }}
              >
                <span>{s.name.replace(/USDT$/, '')}</span>
                <span className={s.verdict === 'APPROVE_LONG' ? 'pos' : s.verdict === 'APPROVE_SHORT' ? 'neg' : 'amber'}>
                  {s.signal === 'HOLD' ? 'HOLD' : `${s.signal} ${s.conviction}%`}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Debate Readout & Risk Verdict */}
        {active && (
          <div className="debate-strip">
            <div className="debate-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Swords size={12} className="cyan" />
                  Debate: {active.name}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Download & copy shareable AI Signal Card PNG"
                    onClick={async () => {
                      try {
                        const mode = await shareSignalCard(active);
                        onNotify?.(
                          mode === 'copied'
                            ? `${active.name} Signal Card downloaded & copied to clipboard!`
                            : `${active.name} Signal Card PNG downloaded!`
                        );
                      } catch {
                        onNotify?.('Failed to generate Signal Card.');
                      }
                    }}
                  >
                    <Share2 size={11} /> Share Card
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => onSelectCoinTicker(active.ticker)}>
                    Open Chart
                  </button>
                </div>
              </div>
              <div className="tug-track">
                <div className="tug-bull" style={{ width: `${bullPct}%` }} />
                <div className="tug-bear" style={{ width: `${100 - bullPct}%` }} />
              </div>
              <div className="debate-cols">
                <div>
                  <div className="pos" style={{ fontSize: 10.5, fontWeight: 700, marginBottom: 2 }}>
                    BULL ({active.debate.bullScore})
                  </div>
                  <ul className="arg-list">
                    {active.debate.bullArgs.slice(0, 2).map((a, i) => (
                      <li key={i}>{toEnglishText(a)}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="neg" style={{ fontSize: 10.5, fontWeight: 700, marginBottom: 2 }}>
                    BEAR ({active.debate.bearScore})
                  </div>
                  <ul className="arg-list">
                    {active.debate.bearArgs.slice(0, 2).map((a, i) => (
                      <li key={i}>{toEnglishText(a)}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="debate-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 700, fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <ShieldCheck size={12} className={active.approved ? 'pos' : 'amber'} />
                  Risk &amp; Fund Verdict
                </span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Size: {fmtUsd(active.trader.allocationUsd)}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 10.5, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
                {toEnglishText(active.verdictReason)}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {active.riskChecks.map((rc) => (
                  <span key={rc.label} className={`badge ${rc.ok ? 'badge-bull' : 'badge-amber'}`} title={toEnglishText(rc.detail)}>
                    {rc.ok ? '✓' : '×'} {toEnglishText(rc.label)}
                  </span>
                ))}
              </div>
              <div className="analyst-gauges">
                {(['nfi_x8', 'trading_agents', 'jesse_trend'] as const).map((sid) => {
                  const st = active.strategies[sid];
                  return (
                    <div key={sid} className="gauge-item">
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5 }}>
                        <span style={{ color: 'var(--text-muted)' }}>{fmtStrategyShort(sid)}</span>
                        <span className={`mono ${st.signal === 'LONG' ? 'pos' : st.signal === 'SHORT' ? 'neg' : ''}`}>
                          {st.score}
                        </span>
                      </div>
                      <div className="gauge-bar-track">
                        <div
                          className="gauge-bar-fill"
                          style={{
                            width: `${st.score}%`,
                            background: st.signal === 'LONG' ? '#10B981' : st.signal === 'SHORT' ? '#EF4444' : '#64748B',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
