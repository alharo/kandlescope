import { AgentEvaluation, PaperState, WalletState } from '../types/trading';
import { fmtPct, fmtPrice, fmtStrategyShort, fmtUsd } from './format';

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

async function exportCanvas(canvas: HTMLCanvasElement, filename: string): Promise<'copied' | 'downloaded'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to generate PNG');

  // Always trigger download so the user gets the image file reliably
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  // Best-effort copy to clipboard as well
  try {
    if (navigator.clipboard && 'ClipboardItem' in window) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return 'copied';
    }
  } catch {
    // Clipboard image write may be blocked by browser permissions; download already succeeded
  }
  return 'downloaded';
}

function drawCardBase(ctx: CanvasRenderingContext2D, W: number, H: number, accent: string) {
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b11');
  bg.addColorStop(0.55, '#0d1523');
  bg.addColorStop(1, '#09101a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow
  const glow = ctx.createRadialGradient(W * 0.78, H * 0.22, 20, W * 0.78, H * 0.22, 420);
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 48; x < W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 48; y < H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Outer card border
  drawRoundRect(ctx, 24, 24, W - 48, H - 48, 22);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

export async function shareSignalCard(ev: AgentEvaluation): Promise<'copied' | 'downloaded'> {
  const W = 1200;
  const H = 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const accent =
    ev.verdict === 'APPROVE_LONG'
      ? '#10B981'
      : ev.verdict === 'APPROVE_SHORT'
      ? '#EF4444'
      : ev.verdict === 'REJECT'
      ? '#F59E0B'
      : '#06B6D4';

  drawCardBase(ctx, W, H, accent);

  // Header
  ctx.fillStyle = '#06B6D4';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('KANDLESCOPE', 60, 78);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px Inter, system-ui, sans-serif';
  ctx.fillText('·  LIVE MULTI-AGENT AI SIGNAL', 214, 77);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px "JetBrains Mono", monospace';
  const dateStr = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  ctx.textAlign = 'right';
  ctx.fillText(dateStr, W - 60, 77);
  ctx.textAlign = 'left';

  // Pair & Price
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 58px Inter, system-ui, sans-serif';
  ctx.fillText(ev.name, 60, 168);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '700 32px "JetBrains Mono", monospace';
  ctx.fillText(`$${fmtPrice(ev.price)}`, 60, 218);

  // Verdict Pill
  const verdictLabel = ev.verdict.replace('_', ' ');
  drawRoundRect(ctx, 60, 246, 260, 48, 12);
  ctx.fillStyle = `${accent}24`;
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '800 22px "JetBrains Mono", monospace';
  ctx.fillText(verdictLabel, 82, 278);

  // Key stats boxes (Conviction, R:R, Lead Strategy, Risk Gate)
  const passCount = ev.riskChecks.filter((c) => c.ok).length;
  const stats = [
    { label: 'CONVICTION', val: `${ev.conviction}%`, color: accent },
    { label: 'RISK / REWARD', val: `${ev.trader.rrRatio}x`, color: '#E2E8F0' },
    { label: 'RISK GATE', val: `${passCount}/${ev.riskChecks.length} PASS`, color: ev.approved ? '#10B981' : '#F59E0B' },
    { label: 'LEAD AGENT', val: fmtStrategyShort(ev.leadStrategy), color: '#A78BFA' },
  ];

  stats.forEach((st, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = 60 + col * 246;
    const by = 324 + row * 94;
    drawRoundRect(ctx, bx, by, 230, 78, 12);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px Inter, system-ui, sans-serif';
    ctx.fillText(st.label, bx + 16, by + 28);

    ctx.fillStyle = st.color;
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText(st.val, bx + 16, by + 60);
  });

  // Right Panel: Bull vs Bear + 4 Analysts
  const rx = 590;
  drawRoundRect(ctx, rx, 114, 550, 398, 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('Bull vs Bear Debate', rx + 28, 154);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`Edge: ${ev.debate.edge} pts`, rx + 522, 154);
  ctx.textAlign = 'left';

  const bullPct = Math.round((ev.debate.bullScore / Math.max(1, ev.debate.bullScore + ev.debate.bearScore)) * 100);
  ctx.fillStyle = '#10B981';
  ctx.font = '800 30px "JetBrains Mono", monospace';
  ctx.fillText(`BULL ${ev.debate.bullScore}`, rx + 28, 198);

  ctx.fillStyle = '#EF4444';
  ctx.textAlign = 'right';
  ctx.fillText(`BEAR ${ev.debate.bearScore}`, rx + 522, 198);
  ctx.textAlign = 'left';

  // Tug bar
  const barX = rx + 28;
  const barW = 494;
  drawRoundRect(ctx, barX, 214, barW, 14, 7);
  ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
  ctx.fill();

  drawRoundRect(ctx, barX, 214, Math.max(14, Math.round((bullPct / 100) * barW)), 14, 7);
  ctx.fillStyle = '#10B981';
  ctx.fill();

  // 4 Analysts
  const analysts = [
    { label: 'Technical', val: ev.analysts.technical, color: '#06B6D4' },
    { label: 'Flow / MACD', val: ev.analysts.flow, color: '#10B981' },
    { label: 'Volatility', val: ev.analysts.volatility, color: '#F59E0B' },
    { label: 'TV Sentiment', val: ev.analysts.sentiment, color: '#A78BFA' },
  ];

  analysts.forEach((a, idx) => {
    const ay = 266 + idx * 54;
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 16px Inter, system-ui, sans-serif';
    ctx.fillText(a.label, barX, ay);

    ctx.fillStyle = a.color;
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${a.val}/100`, barX + barW, ay);
    ctx.textAlign = 'left';

    drawRoundRect(ctx, barX, ay + 10, barW, 12, 6);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();

    drawRoundRect(ctx, barX, ay + 10, Math.max(12, Math.round((a.val / 100) * barW)), 12, 6);
    ctx.fillStyle = a.color;
    ctx.fill();
  });

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px Inter, system-ui, sans-serif';
  ctx.fillText('Paper trading & open-source multi-agent research — not financial advice.', 60, H - 56);

  ctx.fillStyle = '#06B6D4';
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('kandlescope.pages.dev', W - 60, H - 56);
  ctx.textAlign = 'left';

  return exportCanvas(canvas, `kandlescope-signal-${ev.name.toLowerCase()}.png`);
}

export async function sharePortfolioCard(
  state: PaperState,
  wallet?: WalletState | null
): Promise<'copied' | 'downloaded'> {
  const W = 1200;
  const H = 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const returnPct = state.initialBalance > 0 ? ((state.equity - state.initialBalance) / state.initialBalance) * 100 : 0;
  const isUp = returnPct >= 0;
  const accent = isUp ? '#10B981' : '#EF4444';

  drawCardBase(ctx, W, H, accent);

  // Header
  ctx.fillStyle = '#06B6D4';
  ctx.font = '700 20px Inter, system-ui, sans-serif';
  ctx.fillText('KANDLESCOPE', 60, 78);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px Inter, system-ui, sans-serif';
  ctx.fillText('·  AI PAPER PORTFOLIO PnL CARD', 214, 77);

  const tierText = wallet?.connected ? `${wallet.tier.toUpperCase()} TIER` : 'PAPER DESK';
  const gen = state.generations?.[0]?.generation ?? 0;
  ctx.fillStyle = '#A78BFA';
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${tierText}  ·  GEN #${gen}`, W - 60, 77);
  ctx.textAlign = 'left';

  // Big Return %
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText('TOTAL RETURN', 60, 146);

  ctx.fillStyle = accent;
  ctx.font = '800 84px "JetBrains Mono", monospace';
  ctx.fillText(fmtPct(returnPct), 60, 232);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillText(`Equity: ${fmtUsd(state.equity)}`, 60, 282);

  // 4 Stat cards
  const overall = state.analytics?.overall;
  const stats = [
    { label: 'WIN RATE', val: `${(overall?.winRate ?? 0).toFixed(1)}%`, color: '#10B981' },
    { label: 'PROFIT FACTOR', val: `${(overall?.profitFactor ?? 0).toFixed(2)}`, color: '#06B6D4' },
    { label: 'CLOSED TRADES', val: `${state.closedTrades.length}`, color: '#E2E8F0' },
    { label: 'ACTIVE AGENT', val: fmtStrategyShort(state.activeStrategy), color: '#A78BFA' },
  ];

  stats.forEach((st, i) => {
    const bx = 60 + i * 272;
    const by = 432;
    drawRoundRect(ctx, bx, by, 256, 86, 12);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px Inter, system-ui, sans-serif';
    ctx.fillText(st.label, bx + 18, by + 30);

    ctx.fillStyle = st.color;
    ctx.font = '700 24px "JetBrains Mono", monospace';
    ctx.fillText(st.val, bx + 18, by + 64);
  });

  // Equity curve sparkline on right
  const cx = 610;
  const cy = 122;
  const cw = 530;
  const ch = 264;
  drawRoundRect(ctx, cx, cy, cw, ch, 16);
  ctx.fillStyle = 'rgba(10, 14, 21, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const pts =
    state.equityCurve && state.equityCurve.length > 1
      ? state.equityCurve.map((p) => p.equity)
      : [state.initialBalance, state.equity];

  const minV = Math.min(...pts, state.initialBalance) * 0.998;
  const maxV = Math.max(...pts, state.initialBalance) * 1.002;
  const span = Math.max(100, maxV - minV);
  const pad = 28;
  const toX = (i: number) => cx + pad + (i / Math.max(1, pts.length - 1)) * (cw - pad * 2);
  const toY = (v: number) => cy + pad + ((maxV - v) / span) * (ch - pad * 2);

  // Baseline dashed
  const baseY = toY(state.initialBalance);
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx + pad, baseY);
  ctx.lineTo(cx + cw - pad, baseY);
  ctx.stroke();
  ctx.restore();

  // Area fill
  const fillGrad = ctx.createLinearGradient(0, cy, 0, cy + ch);
  fillGrad.addColorStop(0, `${accent}44`);
  fillGrad.addColorStop(1, `${accent}04`);
  ctx.beginPath();
  pts.forEach((v, i) => {
    if (i === 0) ctx.moveTo(toX(i), toY(v));
    else ctx.lineTo(toX(i), toY(v));
  });
  ctx.lineTo(toX(pts.length - 1), cy + ch - pad);
  ctx.lineTo(toX(0), cy + ch - pad);
  ctx.closePath();
  ctx.fillStyle = fillGrad;
  ctx.fill();

  // Line
  ctx.beginPath();
  pts.forEach((v, i) => {
    if (i === 0) ctx.moveTo(toX(i), toY(v));
    else ctx.lineTo(toX(i), toY(v));
  });
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // End dot
  ctx.beginPath();
  ctx.arc(toX(pts.length - 1), toY(pts[pts.length - 1]), 6, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px Inter, system-ui, sans-serif';
  ctx.fillText('Simulated $100K AI Paper Portfolio — autonomous multi-agent research.', 60, H - 52);

  ctx.fillStyle = '#06B6D4';
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText('kandlescope.pages.dev', W - 60, H - 52);
  ctx.textAlign = 'left';

  return exportCanvas(canvas, `kandlescope-pnl-${Date.now()}.png`);
}
