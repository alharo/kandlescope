import { useState } from 'react';
import { LineChart, ShieldAlert, TrendingUp } from 'lucide-react';
import { EventItem, PaperPosition } from '../types/trading';
import { fmtPct, fmtPrice, fmtTime, fmtUsd, toEnglishText } from '../utils/format';

interface LivePositionStageProps {
  openPositions: PaperPosition[];
  events: EventItem[];
  onClosePosition: (id: string) => void;
  onTightenStop: (id: string) => void;
}

export function LivePositionStage({
  openPositions,
  events,
  onClosePosition,
  onTightenStop,
}: LivePositionStageProps) {
  const [selectedId, setSelectedId] = useState<string>('');
  const activePos = openPositions.find((p) => p.id === selectedId) || openPositions[0] || null;

  const renderLiveChart = (pos: PaperPosition) => {
    const W = 470;
    const H = 108;
    const PAD_L = 10;
    const PAD_R = 88;
    const PAD_T = 12;
    const PAD_B = 12;
    const innerW = W - PAD_L - PAD_R - 8;
    const innerH = H - PAD_T - PAD_B;

    const pts =
      pos.priceHistory && pos.priceHistory.length > 1
        ? pos.priceHistory.map((d) => d.p)
        : [pos.entryPrice, pos.currentPrice];

    const levels = [pos.entryPrice, pos.stopLoss, pos.takeProfit, pos.currentPrice];
    if (pos.trailingStop) levels.push(pos.trailingStop);
    const all = [...pts, ...levels];
    const minP = Math.min(...all);
    const maxP = Math.max(...all);
    const span = Math.max(maxP - minP, pos.entryPrice * 0.005);
    const yMin = minP - span * 0.14;
    const yMax = maxP + span * 0.14;

    const toX = (i: number) => PAD_L + (pts.length === 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
    const toY = (p: number) => PAD_T + ((yMax - p) / Math.max(1e-12, yMax - yMin)) * innerH;

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p).toFixed(1)}`).join(' ');
    const lastX = toX(pts.length - 1);
    const lastY = toY(pts[pts.length - 1]);
    const isProfit = pos.unrealizedPnl >= 0;
    const stroke = isProfit ? '#10B981' : '#EF4444';

    const levelLine = (val: number, label: string, color: string, dashed = true) => {
      const y = toY(val);
      return (
        <g key={label}>
          <line x1={PAD_L} y1={y} x2={PAD_L + innerW} y2={y} stroke={color} strokeWidth="1.1" strokeDasharray={dashed ? '4 4' : undefined} opacity="0.85" />
          <text x={PAD_L + innerW + 8} y={y + 3} fill={color} fontSize="9.2" fontFamily="JetBrains Mono, monospace" fontWeight="600">
            {label}
          </text>
        </g>
      );
    };

    return (
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', maxHeight: 112 }}>
        <rect x="0" y="0" width={W} height={H} rx="8" fill="#0a0e15" stroke="#1f2a3c" />
        <rect
          x={PAD_L}
          y={Math.min(toY(pos.entryPrice), toY(pos.takeProfit))}
          width={innerW}
          height={Math.abs(toY(pos.entryPrice) - toY(pos.takeProfit))}
          fill="rgba(16,185,129,0.06)"
        />
        <rect
          x={PAD_L}
          y={Math.min(toY(pos.entryPrice), toY(pos.stopLoss))}
          width={innerW}
          height={Math.abs(toY(pos.entryPrice) - toY(pos.stopLoss))}
          fill="rgba(239,68,68,0.06)"
        />
        {levelLine(pos.takeProfit, `TP ${fmtPrice(pos.takeProfit)}`, '#10B981')}
        {levelLine(pos.entryPrice, `IN ${fmtPrice(pos.entryPrice)}`, '#94A3B8', false)}
        {pos.trailingArmed && pos.trailingStop
          ? levelLine(pos.trailingStop, `TSL ${fmtPrice(pos.trailingStop)}`, '#F59E0B')
          : levelLine(pos.stopLoss, `SL ${fmtPrice(pos.stopLoss)}`, '#EF4444')}
        <path d={linePath} fill="none" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx={lastX} cy={lastY} r="8" fill={stroke} opacity="0.25" className="live-node-pulse" />
        <circle cx={lastX} cy={lastY} r="3.6" fill={stroke} stroke="#080b10" strokeWidth="1.4" />
      </svg>
    );
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 className="panel-title">
          <LineChart size={14} className="pos" />
          Live Position &amp; Trailing Stop
        </h2>
        {openPositions.length > 0 && (
          <select
            className="select"
            aria-label="Select open position"
            value={activePos?.id || ''}
            onChange={(e) => setSelectedId(e.target.value)}
            style={{ padding: '2px 6px', fontSize: 10.5, maxWidth: '100%', minWidth: 0 }}
          >
            {openPositions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.side}) {fmtPct(p.unrealizedPnlPct)}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="panel-body">
        {activePos ? (
          <div className="pos-chart-wrap">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>{activePos.name}</span>
                <span className={`badge ${activePos.side === 'LONG' ? 'badge-bull' : 'badge-bear'}`}>{activePos.side}</span>
                {activePos.trailingArmed && <span className="badge badge-amber">TSL ON</span>}
              </div>
              <span className={`mono ${activePos.unrealizedPnl >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 12, fontWeight: 700 }}>
                {fmtUsd(activePos.unrealizedPnl, true)} ({fmtPct(activePos.unrealizedPnlPct)})
              </span>
            </div>

            {renderLiveChart(activePos)}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, gap: 6 }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--text-secondary)', display: 'flex', gap: 8 }}>
                <span>MFE <strong className="pos">{fmtPct(activePos.mfePct)}</strong></span>
                <span>MAE <strong className="neg">{fmtPct(activePos.maePct)}</strong></span>
                <span>Px <strong>${fmtPrice(activePos.currentPrice)}</strong></span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-sm btn-amber" onClick={() => onTightenStop(activePos.id)}>
                  <ShieldAlert size={11} /> Tighten TSL
                </button>
                <button type="button" className="btn btn-sm btn-bear" onClick={() => onClosePosition(activePos.id)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="empty-state" style={{ padding: '14px 10px', border: '1px dashed var(--border-strong)', borderRadius: 8 }}>
            <TrendingUp size={18} className="cyan" style={{ marginBottom: 4 }} />
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No open positions yet</div>
            <div style={{ fontSize: 10.5, marginTop: 2 }}>
              Agents auto-open when conviction clears Risk Gate, or trade manually from the screener.
            </div>
          </div>
        )}

        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.03em', flexShrink: 0 }}>
          LIVE EXECUTION &amp; LEARNING LOG
        </div>
        <div className="event-feed">
          {events.slice(0, 20).map((ev) => {
            const badgeClass =
              ev.type === 'OPEN_LONG' || ev.type === 'TP_HIT'
                ? 'badge-bull'
                : ev.type === 'OPEN_SHORT' || ev.type === 'SL_HIT'
                ? 'badge-bear'
                : ev.type === 'LEARN_APPLIED' || ev.type === 'CONFIG'
                ? 'badge-violet'
                : ev.type === 'TRAIL_ARMED' || ev.type === 'TRAIL_RAISED'
                ? 'badge-amber'
                : 'badge-cyan';
            return (
              <div key={ev.id} className="event-row">
                <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 9.5 }}>
                  {fmtTime(ev.t)}
                </span>
                <span className={`badge ${badgeClass}`} style={{ fontSize: 9, padding: '1px 4px' }}>
                  {ev.type.replace('_', ' ')}
                </span>
                <span style={{ color: 'var(--text-secondary)' }}>{toEnglishText(ev.message)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
