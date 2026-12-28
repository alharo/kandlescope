/**
 * Top GitHub Profitable Open-Source Crypto Trading Agent Mechanisms
 *
 * 1. nfi_x8         — NostalgiaForInfinity X8 (Freqtrade / iterativv/NostalgiaForInfinity)
 * 2. trading_agents — TauricResearch/TradingAgents 5-Stage Multi-Agent Debate Pipeline
 * 3. jesse_trend    — Jesse AI Breakout + Dynamic ATR Trailing (jesse-ai/jesse)
 * 4. adaptive_meta  — Adaptive Meta-Agent (Self-learned weighted ensemble)
 */

export const STRATEGY_META = {
  nfi_x8: {
    id: 'nfi_x8',
    name: 'NostalgiaForInfinity X8',
    repo: 'iterativv/NostalgiaForInfinity',
    framework: 'Freqtrade',
    style: 'Multi-Timeframe Pullback + Momentum Confluence',
    color: '#10B981',
  },
  trading_agents: {
    id: 'trading_agents',
    name: 'TradingAgents 5-Stage',
    repo: 'TauricResearch/TradingAgents',
    framework: 'LangGraph Multi-Agent',
    style: '4 Analysts → Bull/Bear Debate → Risk Gate → Fund Manager',
    color: '#06B6D4',
  },
  jesse_trend: {
    id: 'jesse_trend',
    name: 'Jesse Trend + ATR Trail',
    repo: 'jesse-ai/jesse',
    framework: 'Jesse AI',
    style: 'ADX Breakout + EMA Ribbon + Dynamic ATR Trailing Stop',
    color: '#F59E0B',
  },
  adaptive_meta: {
    id: 'adaptive_meta',
    name: 'Adaptive Meta-Agent',
    repo: 'Hybrid Self-Learning Ensemble',
    framework: 'Meta-Optimizer',
    style: 'Auto-weighted ensemble learned from historical & live analytics',
    color: '#A78BFA',
  },
};

export const DEFAULT_PARAMS = {
  minAdx: 20,
  rsiBuyCeiling: 68,
  rsiOversoldDip: 40,
  minConviction: 56,
  minVolumeUsd: 2000000,
  tpPct: 4.5,
  slPct: 2.2,
  trailingArmPct: 1.8,
  trailingOffsetPct: 1.1,
  riskPerTradePct: 1.5,
  maxAllocationPct: 18,
  maxVolatilityD: 16,
  maxOpenPositions: 6,
};

export const DEFAULT_WEIGHTS = {
  nfi_x8: 0.36,
  trading_agents: 0.36,
  jesse_trend: 0.28,
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/**
 * Evaluate NostalgiaForInfinity X8 (Freqtrade) mechanism
 */
function scoreNfiX8(coin, params) {
  let bull = 35;
  let bear = 35;
  const notes = [];

  const uptrendMacro = coin.ema20_1h >= coin.ema50_1h * 0.992 && coin.close >= coin.ema200 * 0.96;
  const downtrendMacro = coin.ema20_1h < coin.ema50_1h * 0.992 && coin.close < coin.ema50;
  const macdBull1h = coin.macd1h >= coin.macdSignal1h;
  const macdBull15m = coin.macd15m >= coin.macdSignal15m;
  const bbPos = coin.bbUpper > coin.bbLower ? (coin.close - coin.bbLower) / (coin.bbUpper - coin.bbLower) : 0.5;

  // Classic NFI dip-in-uptrend entry
  if (uptrendMacro && coin.rsi15m <= params.rsiOversoldDip + 10) {
    bull += 26;
    notes.push(`Healthy dip pullback: RSI 15m ${round(coin.rsi15m, 1)} inside macro uptrend.`);
  } else if (uptrendMacro && coin.rsi1h >= 44 && coin.rsi1h <= params.rsiBuyCeiling) {
    bull += 18;
    notes.push(`Bullish 1h EMA structure (${round(coin.ema20_1h, 4)} > EMA50) with safe RSI.`);
  }

  if (bbPos < 0.28 && coin.rsi < 45) {
    bull += 14;
    notes.push(`Price near BB Lower (${round(bbPos * 100, 0)}% band), mean-reversion setup.`);
  }

  if (macdBull1h && macdBull15m) {
    bull += 14;
    notes.push('MACD 15m & 1h bullish cross confluence.');
  } else if (!macdBull1h && !macdBull15m) {
    bear += 18;
    notes.push('MACD 15m & 1h bearish divergence.');
  }

  if (downtrendMacro && coin.rsi15m > 58) {
    bear += 24;
    notes.push(`Dead-cat bounce RSI 15m ${round(coin.rsi15m, 1)} inside macro downtrend.`);
  } else if (coin.rsi > 74) {
    bear += 20;
    notes.push(`Extreme overbought (RSI ${round(coin.rsi, 1)}), pullback risk.`);
  }

  if (coin.quoteVolume >= params.minVolumeUsd) {
    bull += 5;
  } else {
    bear += 8;
  }

  bull = clamp(bull, 5, 98);
  bear = clamp(bear, 5, 98);
  const net = bull - bear;
  const signal = net >= 16 ? 'LONG' : net <= -16 ? 'SHORT' : 'HOLD';
  const score = clamp(Math.round(50 + net * 0.9), 0, 100);

  return { strategy: 'nfi_x8', score, bull, bear, signal, notes };
}

/**
 * Evaluate Jesse Trend + ATR Trailing mechanism
 */
function scoreJesseTrend(coin, params) {
  let bull = 32;
  let bear = 32;
  const notes = [];

  const strongAdx = coin.adx1h >= params.minAdx;
  const ribbonBull = coin.close > coin.ema20 && coin.ema20 > coin.ema50;
  const ribbonBear = coin.close < coin.ema20 && coin.ema20 < coin.ema50;

  if (strongAdx) {
    if (ribbonBull && coin.recommendAll >= 0.25 && coin.rsi1h <= params.rsiBuyCeiling + 4) {
      bull += 34;
      notes.push(`Strong trend breakout: ADX 1h ${round(coin.adx1h, 1)}, EMA20 > EMA50, TV Rating ${round(coin.recommendAll, 2)}.`);
    } else if (ribbonBear && coin.recommendAll <= -0.25 && coin.rsi1h >= 28) {
      bear += 34;
      notes.push(`Strong trend breakdown: ADX 1h ${round(coin.adx1h, 1)}, price below EMA20/50.`);
    }
  } else {
    notes.push(`ADX 1h ${round(coin.adx1h, 1)} < ${params.minAdx} (weak/sideways market).`);
  }

  if (coin.change1h > 0.6 && coin.change15m > 0.15) {
    bull += 14;
    notes.push(`Multi-bar upward momentum (+${round(coin.change1h, 2)}% 1h).`);
  } else if (coin.change1h < -0.6 && coin.change15m < -0.15) {
    bear += 14;
    notes.push(`Multi-bar downward momentum (${round(coin.change1h, 2)}% 1h).`);
  }

  if (coin.recommendMA >= 0.4) bull += 10;
  if (coin.recommendMA <= -0.4) bear += 10;

  bull = clamp(bull, 5, 98);
  bear = clamp(bear, 5, 98);
  const net = bull - bear;
  const signal = strongAdx && net >= 18 ? 'LONG' : strongAdx && net <= -18 ? 'SHORT' : 'HOLD';
  const score = clamp(Math.round(50 + net * 0.9), 0, 100);

  return { strategy: 'jesse_trend', score, bull, bear, signal, notes };
}

/**
 * Evaluate TauricResearch/TradingAgents 5-Stage Pipeline
 */
function scoreTradingAgents(coin, params) {
  // Stage 1: 4 Parallel Analysts
  const emaAlign = coin.close > coin.ema20 ? 18 : -16;
  const emaTrend = coin.ema20 > coin.ema50 ? 16 : -14;
  const rsiBias = coin.rsi > 48 && coin.rsi < 72 ? 12 : coin.rsi <= 32 ? 15 : coin.rsi >= 76 ? -18 : -6;
  const technicalScore = clamp(Math.round(50 + emaAlign + emaTrend + rsiBias), 0, 100);

  const macdDiff = coin.macd1h - coin.macdSignal1h;
  const flowBias =
    (macdDiff >= 0 ? 16 : -16) +
    clamp(coin.change1h * 6, -18, 18) +
    (coin.quoteVolume >= params.minVolumeUsd ? 10 : -10);
  const flowScore = clamp(Math.round(50 + flowBias), 0, 100);

  const volPenalty = coin.volatilityD > params.maxVolatilityD ? -25 : coin.volatilityD < 1.2 ? -10 : 12;
  const adxBonus = coin.adx1h >= params.minAdx ? 18 : -8;
  const volatilityScore = clamp(Math.round(55 + volPenalty + adxBonus), 0, 100);

  const sentimentScore = clamp(Math.round(50 + coin.recommendAll * 46), 0, 100);

  const bullArgs = [];
  const bearArgs = [];

  if (technicalScore >= 60) bullArgs.push(`Bullish technicals (${technicalScore}): price holding EMA20/50.`);
  else bearArgs.push(`Weak technicals (${technicalScore}): trend structure unconfirmed.`);

  if (coin.recommendAll >= 0.3) bullArgs.push(`TradingView Rating ${coin.ratingLabel.replace('_', ' ')} (${round(coin.recommendAll, 2)}).`);
  else if (coin.recommendAll <= -0.25) bearArgs.push(`TradingView sell pressure ${coin.ratingLabel.replace('_', ' ')} (${round(coin.recommendAll, 2)}).`);

  if (coin.macd1h >= coin.macdSignal1h) bullArgs.push('Positive 1h MACD histogram — rising momentum.');
  else bearArgs.push('1h MACD below signal line — continuation risk.');

  if (coin.rsi >= 72) bearArgs.push(`Daily RSI ${round(coin.rsi, 1)} overbought, distribution risk.`);
  if (coin.rsi <= 36) bullArgs.push(`RSI ${round(coin.rsi, 1)} near oversold, rebound zone.`);

  if (coin.volatilityD > params.maxVolatilityD * 0.8) {
    bearArgs.push(`High volatility (${round(coin.volatilityD, 1)}%) raises stop-out risk.`);
  }
  if (coin.adx1h >= params.minAdx) {
    bullArgs.push(`1h ADX ${round(coin.adx1h, 1)} supports trend follow-through.`);
  } else {
    bearArgs.push(`Weak 1h ADX ${round(coin.adx1h, 1)} — whipsaw/fakeout risk.`);
  }

  const bull = clamp(Math.round((technicalScore * 0.32 + flowScore * 0.28 + sentimentScore * 0.25 + volatilityScore * 0.15)), 5, 98);
  const bear = clamp(Math.round(100 - (technicalScore * 0.30 + flowScore * 0.26 + sentimentScore * 0.28 + (coin.volatilityD > params.maxVolatilityD ? 5 : 16))), 5, 98);
  const net = bull - bear;
  const signal = net >= 14 ? 'LONG' : net <= -14 ? 'SHORT' : 'HOLD';
  const score = clamp(Math.round((technicalScore + flowScore + volatilityScore + sentimentScore) / 4), 0, 100);

  return {
    strategy: 'trading_agents',
    score,
    bull,
    bear,
    signal,
    analysts: {
      technical: technicalScore,
      flow: flowScore,
      volatility: volatilityScore,
      sentiment: sentimentScore,
    },
    bullArgs: bullArgs.slice(0, 3),
    bearArgs: bearArgs.slice(0, 3),
    notes: [...bullArgs.slice(0, 1), ...bearArgs.slice(0, 1)],
  };
}

const STABLE_BASES = new Set([
  'USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'USD1', 'USDE',
  'PYUSD', 'EUR', 'RWUSD', 'U', 'XUSD', 'RLUSD', 'USDS', 'USDD', 'BFUSD',
]);

export function isStablecoinPair(coin) {
  const base = String(coin.name || '').replace(/(USDT|USDC|USD|BTC)$/i, '').toUpperCase();
  if (STABLE_BASES.has(base)) return true;
  if (coin.close >= 0.985 && coin.close <= 1.015 && (coin.volatilityD ?? 5) < 0.8) return true;
  return false;
}

/**
 * Full 5-Stage Multi-Agent Evaluation for a Screened Coin
 */
export function evaluateCoin(
  coin,
  params = DEFAULT_PARAMS,
  weights = DEFAULT_WEIGHTS,
  portfolio = {},
  activeStrategy = 'adaptive_meta',
  options = {}
) {
  const nfi = scoreNfiX8(coin, params);
  const ta = scoreTradingAgents(coin, params);
  const jesse = scoreJesseTrend(coin, params);

  const totalW = (weights.nfi_x8 || 0.33) + (weights.trading_agents || 0.34) + (weights.jesse_trend || 0.33);
  const wn = (weights.nfi_x8 || 0.33) / totalW;
  const wt = (weights.trading_agents || 0.34) / totalW;
  const wj = (weights.jesse_trend || 0.33) / totalW;

  const ensembleScore = Math.round(nfi.score * wn + ta.score * wt + jesse.score * wj);
  const ensembleBull = Math.round(nfi.bull * wn + ta.bull * wt + jesse.bull * wj);
  const ensembleBear = Math.round(nfi.bear * wn + ta.bear * wt + jesse.bear * wj);

  const chosen =
    activeStrategy === 'nfi_x8'
      ? nfi
      : activeStrategy === 'trading_agents'
      ? ta
      : activeStrategy === 'jesse_trend'
      ? jesse
      : {
          strategy: 'adaptive_meta',
          score: ensembleScore,
          bull: ensembleBull,
          bear: ensembleBear,
          signal:
            ensembleBull - ensembleBear >= 12
              ? 'LONG'
              : ensembleBear - ensembleBull >= 12
              ? 'SHORT'
              : 'HOLD',
        };

  const conviction = Math.max(chosen.bull, chosen.bear);
  const edge = Math.abs(chosen.bull - chosen.bear);

  // Trader Proposal (ATR-adaptive Stop-Loss & Take-Profit)
  const atrPct = coin.close > 0 ? (coin.atr / coin.close) * 100 : 2.2;
  const slPct = clamp(round(Math.max(params.slPct, Math.min(atrPct * 1.15, params.slPct * 1.6)), 2), 0.5, 15.0);
  const tpPct = clamp(round(Math.max(params.tpPct, slPct * 1.15), 2), 1.0, 30.0);
  const side = chosen.signal === 'SHORT' ? 'SHORT' : chosen.signal === 'LONG' ? 'LONG' : 'HOLD';
  const entry = coin.close;
  const stopLoss = side === 'LONG' ? entry * (1 - slPct / 100) : side === 'SHORT' ? entry * (1 + slPct / 100) : null;
  const takeProfit = side === 'LONG' ? entry * (1 + tpPct / 100) : side === 'SHORT' ? entry * (1 - tpPct / 100) : null;
  const rrRatio = slPct > 0 ? round(tpPct / slPct, 2) : 0;

  // Risk Management Gate
  const riskChecks = [];
  let riskPassed = true;
  const equity = Math.max(0, Number.isFinite(portfolio.equity) ? portfolio.equity : 100000);
  const openCount = portfolio.openCount || 0;
  const hasTicker = (portfolio.openTickers || []).includes(coin.ticker);
  const cash = Math.max(0, Number.isFinite(portfolio.cash) ? portfolio.cash : equity);

  if (side === 'HOLD') {
    riskPassed = false;
    riskChecks.push({ label: 'Signal', ok: false, detail: 'Neutral (HOLD)' });
  } else {
    riskChecks.push({ label: 'Signal', ok: true, detail: `${side} (${conviction}%)` });
  }

  const tradeDirection = options.tradeDirection || 'BOTH';
  if (tradeDirection !== 'BOTH') {
    const dirOk =
      side === 'HOLD' ||
      (tradeDirection === 'LONG_ONLY' && side === 'LONG') ||
      (tradeDirection === 'SHORT_ONLY' && side === 'SHORT');
    if (!dirOk) riskPassed = false;
    riskChecks.push({
      label: 'Direction',
      ok: dirOk,
      detail: dirOk ? `${side} allowed` : `${tradeDirection.replace('_', ' ')} only`,
    });
  }

  const volOk = coin.volatilityD <= params.maxVolatilityD;
  if (!volOk) riskPassed = false;
  riskChecks.push({ label: 'Volatility', ok: volOk, detail: `${round(coin.volatilityD, 1)}% / max ${params.maxVolatilityD}%` });

  const liqOk = coin.quoteVolume >= params.minVolumeUsd;
  if (!liqOk) riskPassed = false;
  riskChecks.push({ label: 'Liquidity', ok: liqOk, detail: `$${round(coin.quoteVolume / 1e6, 1)}M` });

  const notStable = !isStablecoinPair(coin);
  if (!notStable) riskPassed = false;
  riskChecks.push({ label: 'Non-Stable', ok: notStable, detail: notStable ? 'Volatile asset' : 'Stablecoin peg' });

  const convOk = conviction >= params.minConviction && edge >= 10;
  if (!convOk) riskPassed = false;
  riskChecks.push({ label: 'Conviction', ok: convOk, detail: `${conviction}% (min ${params.minConviction}%)` });

  const slotOk = openCount < params.maxOpenPositions && !hasTicker;
  if (!slotOk && side !== 'HOLD') riskPassed = false;
  riskChecks.push({ label: 'Risk Slot', ok: slotOk, detail: hasTicker ? 'Already open' : `${openCount}/${params.maxOpenPositions}` });

  // Fractional Kelly-inspired Position Sizing
  const winProb = clamp(conviction / 100, 0.4, 0.78);
  const b = rrRatio || 2;
  const kelly = Math.max(0.1, (winProb * b - (1 - winProb)) / b);
  const riskUsd = equity * (params.riskPerTradePct / 100) * clamp(kelly * 1.4, 0.6, 1.35);
  const rawNotional = slPct > 0 ? riskUsd / (slPct / 100) : equity * 0.1;
  const maxNotional = equity * (params.maxAllocationPct / 100);
  const allocationUsd = round(Math.max(0, Math.min(rawNotional, maxNotional, cash * 0.92)), 2);

  // Fund Manager Final Gate
  const approved = riskPassed && allocationUsd >= 500 && side !== 'HOLD';
  const verdict = approved ? `APPROVE_${side}` : side === 'HOLD' ? 'HOLD' : 'REJECT';
  const verdictReason = approved
    ? `Approved by ${STRATEGY_META[activeStrategy]?.name || activeStrategy}: R:R ${rrRatio}x, conviction ${conviction}%, size $${allocationUsd.toLocaleString('en-US')}.`
    : side === 'HOLD'
    ? 'Bull vs Bear debate has insufficient directional edge.'
    : `Blocked by Risk Gate: ${riskChecks.filter((c) => !c.ok).map((c) => `${c.label} (${c.detail})`).join(', ')}.`;

  // Pick winning sub-strategy label for attribution when running meta-agent
  const ranked = [nfi, ta, jesse].sort((a, b) => Math.abs(b.bull - b.bear) - Math.abs(a.bull - a.bear));
  const leadStrategy = activeStrategy === 'adaptive_meta' ? ranked[0].strategy : activeStrategy;

  return {
    ticker: coin.ticker,
    name: coin.name,
    exchange: coin.exchange,
    price: coin.close,
    change: coin.change,
    rsi: coin.rsi,
    adx: coin.adx1h,
    recommendAll: coin.recommendAll,
    activeStrategy,
    leadStrategy,
    agentScore: chosen.score,
    signal: side,
    verdict,
    approved,
    verdictReason,
    conviction,
    analysts: ta.analysts,
    debate: {
      bullScore: chosen.bull,
      bearScore: chosen.bear,
      edge,
      bullArgs: ta.bullArgs.length ? ta.bullArgs : nfi.notes.slice(0, 2),
      bearArgs: ta.bearArgs.length ? ta.bearArgs : ['Awaiting further volume and trend confirmation.'],
    },
    trader: {
      side,
      entry,
      stopLoss,
      takeProfit,
      slPct,
      tpPct,
      rrRatio,
      allocationUsd,
      trailingArmPct: params.trailingArmPct,
      trailingOffsetPct: params.trailingOffsetPct,
    },
    riskChecks,
    strategies: {
      nfi_x8: { score: nfi.score, signal: nfi.signal, bull: nfi.bull, bear: nfi.bear },
      trading_agents: { score: ta.score, signal: ta.signal, bull: ta.bull, bear: ta.bear },
      jesse_trend: { score: jesse.score, signal: jesse.signal, bull: jesse.bull, bear: jesse.bear },
    },
    evaluatedAt: Date.now(),
  };
}
