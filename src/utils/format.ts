export function fmtPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  if (val === 0) return '0';
  if (val >= 1000) return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (val >= 1) return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  if (val >= 0.01) return val.toFixed(5);
  return val.toFixed(7);
}

export function fmtUsd(val: number | null | undefined, signed = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  const abs = Math.abs(val);
  const str = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (val < 0) return `-$${str}`;
  if (signed && val > 0) return `+$${str}`;
  return `$${str}`;
}

export function fmtCompactUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val) || val <= 0) return '-';
  if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
  if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `$${(val / 1e3).toFixed(0)}K`;
  return `$${val.toFixed(0)}`;
}

export function fmtPct(val: number | null | undefined, signed = true): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '-';
  const sign = signed && val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

export function fmtTime(ts: number | null | undefined): string {
  if (!ts) return '-';
  return new Date(ts).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function fmtRatingLabel(label: string): string {
  switch (label) {
    case 'STRONG_BUY':
      return 'Strong Buy';
    case 'BUY':
      return 'Buy';
    case 'STRONG_SELL':
      return 'Strong Sell';
    case 'SELL':
      return 'Sell';
    default:
      return 'Neutral';
  }
}

export function fmtStrategyShort(id: string): string {
  switch (id) {
    case 'nfi_x8':
      return 'NFI-X8';
    case 'trading_agents':
      return 'TradingAgents';
    case 'jesse_trend':
      return 'Jesse ATR';
    case 'adaptive_meta':
      return 'Meta-Agent';
    default:
      return id;
  }
}

/**
 * Normalizes any legacy/cached Indonesian backend messages (from persisted state
 * or an un-restarted Node server process) into clean English for display.
 */
export function toEnglishText(text: string | null | undefined): string {
  if (!text) return '';
  let s = text;

  const exactPairs: Array<[string | RegExp, string]> = [
    // Risk gate labels
    [/^Sinyal$/, 'Signal'],
    [/^Volatilitas$/, 'Volatility'],
    [/^Likuiditas$/, 'Liquidity'],
    [/^Konviksi$/, 'Conviction'],
    [/^Slot Risiko$/, 'Risk Slot'],
    [/Sudah terbuka/g, 'Already open'],
    [/Aset volatil/g, 'Volatile asset'],
    [/Netral \(HOLD\)/g, 'Neutral (HOLD)'],

    // Verdict messages
    [/Ditolak Risk Gate:/g, 'Blocked by Risk Gate:'],
    [/Disetujui /g, 'Approved by '],
    [/Debat Bull vs Bear belum memiliki keunggulan arah yang cukup\./g, 'Bull vs Bear debate has insufficient directional edge.'],
    [/Order manual /g, 'Manual order '],
    [/ pada /g, ' on '],
    [/\bSinyal\b/g, 'Signal'],
    [/\bVolatilitas\b/g, 'Volatility'],
    [/\bLikuiditas\b/g, 'Liquidity'],
    [/\bKonviksi\b/g, 'Conviction'],
    [/\bSlot Risiko\b/g, 'Risk Slot'],
    [/\bkonviksi\b/g, 'conviction'],
    [/\balokasi\b/g, 'size'],
    [/\/ maks /g, '/ max '],

    // Debate bullets (TradingAgents, NFI-X8, Jesse)
    [/Teknis bullish \(skor (\d+)\): harga stabil terhadap EMA20\/50\./g, 'Bullish technicals ($1): price holding EMA20/50.'],
    [/Teknis lemah \(skor (\d+)\): struktur tren belum terkonfirmasi\./g, 'Weak technicals ($1): trend structure unconfirmed.'],
    [/Tekanan jual TradingView /g, 'TradingView sell pressure '],
    [/Histogram MACD 1h positif — arus momentum menguat\./g, 'Positive 1h MACD histogram — rising momentum.'],
    [/MACD 1h di bawah signal line — risiko lanjutan koreksi\./g, '1h MACD below signal line — continuation risk.'],
    [/RSI harian ([\d.]+) jenuh beli, potensi distribusi\./g, 'Daily RSI $1 overbought, distribution risk.'],
    [/RSI ([\d.]+) mendekati oversold, area rebound\./g, 'RSI $1 near oversold, rebound zone.'],
    [/Volatilitas tinggi \(([\d.]+)%\) memperbesar risiko stop-out\./g, 'High volatility ($1%) raises stop-out risk.'],
    [/Kekuatan tren ADX 1h ([\d.]+) mendukung follow-through\./g, '1h ADX $1 supports trend follow-through.'],
    [/ADX 1h ([\d.]+) lemah — rentan whipsaw\/fakeout\./g, 'Weak 1h ADX $1 — whipsaw/fakeout risk.'],
    [/Menunggu konfirmasi volume dan struktur tren lebih lanjut\./g, 'Awaiting further volume and trend confirmation.'],
    [/Dip pullback sehat: RSI 15m ([\d.]+) di dalam macro uptrend\./g, 'Healthy dip pullback: RSI 15m $1 inside macro uptrend.'],
    [/Struktur EMA 1h bullish \(([\d.]+) > EMA50\) dengan RSI aman\./g, 'Bullish 1h EMA structure ($1 > EMA50) with safe RSI.'],
    [/Harga dekat BB Lower \(([\d.]+)% band\), potensi mean reversion\./g, 'Price near BB Lower ($1% band), mean-reversion setup.'],
    [/Konfluensi MACD 15m & 1h bullish cross\./g, 'MACD 15m & 1h bullish cross confluence.'],
    [/MACD 15m & 1h bearish divergence\./g, 'MACD 15m & 1h bearish divergence.'],
    [/Dead-cat bounce RSI 15m ([\d.]+) di macro downtrend\./g, 'Dead-cat bounce RSI 15m $1 inside macro downtrend.'],
    [/Overbought ekstrem \(RSI ([\d.]+)\), rawan pullback\./g, 'Extreme overbought (RSI $1), pullback risk.'],
    [/Breakout tren kuat: /g, 'Strong trend breakout: '],
    [/Breakdown tren kuat: /g, 'Strong trend breakdown: '],
    [/harga di bawah EMA20\/50\./g, 'price below EMA20/50.'],
    [/\(market sideways\/lemah\)\./g, '(weak/sideways market).'],
    [/Momentum multi-bar naik/g, 'Multi-bar upward momentum'],
    [/Momentum multi-bar turun/g, 'Multi-bar downward momentum'],

    // Ongoing Trade Diagnostics
    [/Momentum masih sehat dan searah posisi\./g, 'Momentum remains healthy and aligned with position.'],
    [/Momentum berbalik tajam \(drift ([^)]+)\); kandidat exit defensif\./g, 'Momentum reversed sharply (drift $1); defensive exit candidate.'],
    [/Tekanan beli meningkat tajam \(drift ([^)]+)\); kandidat exit defensif\./g, 'Buy pressure spiked (drift $1); defensive exit candidate.'],
    [/Profit sempat \+([\d.]+)% lalu terkoreksi -([\d.]+)%; kencangkan Trailing Stop\./g, 'Peaked at +$1% then pulled back -$2%; tighten Trailing Stop.'],
    [/Sudah profit \+([\d.]+)%; geser Stop-Loss ke breakeven\./g, 'Profit at +$1%; move Stop-Loss to breakeven.'],
    [/MAE dalam \(([^)]+)\); pantau ketat dekat Stop-Loss\./g, 'Deep MAE ($1); watch closely near Stop-Loss.'],

    // Execution & Learning Event Log
    [/^Debat /g, 'Debate '],
    [/^Tutup /g, 'Close '],
    [/^Trailing Stop aktif untuk /g, 'Trailing Stop armed for '],
    [/ di ([\d.]+) \(\+/g, ' at $1 (+'],
    [/ dinaikkan ke /g, ' raised to '],
    [/ dikencangkan manual ke /g, ' tightened to '],
    [/^Analisa Gen #(\d+) diterapkan/g, 'Applied Gen #$1 analysis'],
    [/^Optimasi Gen #(\d+): ([^.]+)\. /g, 'Optimized Gen #$1: $2. '],
    [/^Simulasi walk-forward selesai: (\d+) trade dievaluasi pada data live TradingView\./g, 'Walk-forward simulation complete: $1 trades evaluated on live TradingView data.'],
    [/^Paper Trading Engine siap dengan modal virtual /g, 'Paper Trading Engine initialized with '],
    [/ & 3 arsitektur agen GitHub\./g, ' & 3 GitHub agent architectures.'],
    [/Terbaik /g, 'Best '],
    [/unggul\./g, 'leads.'],

    // Self-Learning Generations findings & changes
    [/Strategi paling profitable saat ini:/g, 'Most profitable agent:'],
    [/Bobot ensemble diperbarui:/g, 'Ensemble weights updated:'],
    [/Regime ADX <20 merugikan \(avg ([\d.-]+)% dari (\d+) trade\)\./g, 'ADX <20 regime lost avg $1% across $2 trades.'],
    [/minAdx dinaikkan (\d+) → (\d+) untuk filter market sideways\./g, 'minAdx raised $1 → $2 to filter sideways chop.'],
    [/minAdx dilonggarkan tipis (\d+) → (\d+) untuk menangkap peluang lebih awal\./g, 'minAdx eased $1 → $2 to catch trends earlier.'],
    [/Entry di RSI >70 memiliki win rate rendah \(([\d.]+)%\)\./g, 'RSI >70 entries had low win rate ($1%).'],
    [/rsiBuyCeiling diturunkan (\d+) → (\d+)\./g, 'rsiBuyCeiling lowered $1 → $2.'],
    [/Rata-rata profit terkoreksi \(give-back\) ([\d.]+)% sebelum exit\./g, 'Average profit give-back was $1% before exit.'],
    [/trailingOffsetPct dikencangkan ([\d.]+)% → ([\d.]+)%\./g, 'trailingOffsetPct tightened $1% → $2%.'],
    [/Pemenang rata-rata mencapai MFE \+([\d.]+)% — ruang Take Profit dapat diperlebar\./g, 'Winners averaged MFE +$1% — expanding Take Profit target.'],
    [/tpPct dinaikkan ([\d.]+)% → ([\d.]+)%\./g, 'tpPct raised $1% → $2%.'],
    [/minConviction diperketat (\d+)% → (\d+)% \(mode selektif\)\./g, 'minConviction tightened $1% → $2% (selective mode).'],
    [/minConviction dioptimalkan (\d+)% → (\d+)% untuk compounding\./g, 'minConviction tuned $1% → $2% for compounding.'],
    [/riskPerTradePct diturunkan defensif ([\d.]+)% → ([\d.]+)%\./g, 'riskPerTradePct reduced defensively $1% → $2%.'],
    [/riskPerTradePct dinaikkan terukur ([\d.]+)% → ([\d.]+)%\./g, 'riskPerTradePct scaled cautiously $1% → $2%.'],
    [/TSL dikencangkan/g, 'TSL tightened'],
    [/SL digeser ke breakeven\./g, 'SL moved to breakeven.'],
    [/Mengamankan (\d+) posisi terbuka berdasarkan diagnosa MFE\/momentum live\./g, 'Protected $1 open position(s) from live MFE/momentum diagnostics.'],
    [/Data closed trade masih sedikit \(<3\)\. Sistem melakukan pengamanan posisi aktif dan mempertahankan parameter awal\./g, 'Insufficient closed trades (<3). Protected active positions and kept baseline parameters.'],
  ];

  for (const [pattern, replacement] of exactPairs) {
    s = s.replace(pattern, replacement);
  }
  return s;
}
