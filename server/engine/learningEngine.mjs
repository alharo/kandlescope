import { STRATEGY_META } from './tradingAgents.mjs';

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function calcStrategyMetrics(trades) {
  const total = trades.length;
  if (total === 0) {
    return {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      profitFactor: 0,
      expectancy: 0,
      expectancyPct: 0,
      totalPnl: 0,
      avgWinPct: 0,
      avgLossPct: 0,
      avgHoldMinutes: 0,
      sharpeRatio: 0,
    };
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);
  const winRate = (wins.length / total) * 100;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 4.5 : 0;
  const avgWinPct = wins.length ? wins.reduce((s, t) => s + t.pnlPct, 0) / wins.length : 0;
  const avgLossPct = losses.length ? losses.reduce((s, t) => s + t.pnlPct, 0) / losses.length : 0;
  const expectancy = totalPnl / total;
  const expectancyPct = trades.reduce((s, t) => s + t.pnlPct, 0) / total;
  const avgHoldMinutes =
    trades.reduce((s, t) => s + Math.max(0.5, (t.closedAt - t.openedAt) / 60000), 0) / total;

  // Approximate per-trade Sharpe ratio
  const returns = trades.map((t) => t.pnlPct);
  const mean = returns.reduce((s, r) => s + r, 0) / total;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, total - 1);
  const std = Math.sqrt(variance);
  const sharpeRatio = std > 0.01 ? (mean / std) * Math.sqrt(Math.min(total, 20)) : 0;

  return {
    totalTrades: total,
    wins: wins.length,
    losses: losses.length,
    winRate: round(winRate, 1),
    profitFactor: round(Math.min(profitFactor, 9.99), 2),
    expectancy: round(expectancy, 2),
    expectancyPct: round(expectancyPct, 2),
    totalPnl: round(totalPnl, 2),
    avgWinPct: round(avgWinPct, 2),
    avgLossPct: round(avgLossPct, 2),
    avgHoldMinutes: round(avgHoldMinutes, 1),
    sharpeRatio: round(sharpeRatio, 2),
  };
}

function calcMaxDrawdownPct(equityCurve) {
  if (!equityCurve || equityCurve.length === 0) return 0;
  let peak = equityCurve[0].equity;
  let maxDd = 0;
  for (const pt of equityCurve) {
    if (pt.equity > peak) peak = pt.equity;
    const dd = peak > 0 ? ((peak - pt.equity) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }
  return round(maxDd, 2);
}

function bucketAttribution(trades, getBucket, labels) {
  const map = new Map(labels.map((l) => [l, []]));
  for (const t of trades) {
    const b = getBucket(t);
    if (!map.has(b)) map.set(b, []);
    map.get(b).push(t);
  }
  return labels.map((label) => {
    const list = map.get(label) || [];
    const wins = list.filter((t) => t.pnl > 0).length;
    const avgPnlPct = list.length ? list.reduce((s, t) => s + t.pnlPct, 0) / list.length : 0;
    const totalPnl = list.reduce((s, t) => s + t.pnl, 0);
    return {
      label,
      trades: list.length,
      winRate: list.length ? round((wins / list.length) * 100, 1) : 0,
      avgPnlPct: round(avgPnlPct, 2),
      totalPnl: round(totalPnl, 2),
    };
  });
}

export function analyzeOngoingTrades(openPositions) {
  return (openPositions || []).map((pos) => {
    const mfePct = pos.mfePct ?? Math.max(0, pos.unrealizedPnlPct);
    const maePct = pos.maePct ?? Math.min(0, pos.unrealizedPnlPct);
    const giveBackPct = round(Math.max(0, mfePct - pos.unrealizedPnlPct), 2);
    const recDrift = round((pos.currentRecommendAll ?? pos.entryRecommendAll ?? 0) - (pos.entryRecommendAll ?? 0), 2);

    let action = 'HOLD_STRONG';
    let severity = 'ok';
    let message = 'Momentum remains healthy and aligned with position.';

    if (pos.side === 'LONG' && recDrift <= -0.45 && pos.unrealizedPnlPct < -0.8) {
      action = 'EXIT_DECAY';
      severity = 'danger';
      message = `Momentum reversed sharply (drift ${recDrift}); defensive exit candidate.`;
    } else if (pos.side === 'SHORT' && recDrift >= 0.45 && pos.unrealizedPnlPct < -0.8) {
      action = 'EXIT_DECAY';
      severity = 'danger';
      message = `Buy pressure spiked (drift +${recDrift}); defensive exit candidate.`;
    } else if (mfePct >= 1.5 && giveBackPct >= 0.9) {
      action = 'TIGHTEN_TSL';
      severity = 'warn';
      message = `Peaked at +${round(mfePct, 2)}% then pulled back -${giveBackPct}%; tighten Trailing Stop.`;
    } else if (pos.unrealizedPnlPct >= 1.2 && !pos.trailingArmed) {
      action = 'MOVE_SL_BREAKEVEN';
      severity = 'info';
      message = `Profit at +${round(pos.unrealizedPnlPct, 2)}%; move Stop-Loss to breakeven.`;
    } else if (maePct <= -1.6 && pos.unrealizedPnlPct <= -1.1) {
      action = 'WATCH_RISK';
      severity = 'warn';
      message = `Deep MAE (${round(maePct, 2)}%); watch closely near Stop-Loss.`;
    }

    return {
      positionId: pos.id,
      ticker: pos.ticker,
      name: pos.name,
      side: pos.side,
      strategy: pos.leadStrategy || pos.strategy,
      unrealizedPnlPct: round(pos.unrealizedPnlPct, 2),
      mfePct: round(mfePct, 2),
      maePct: round(maePct, 2),
      giveBackPct,
      recDrift,
      action,
      severity,
      message,
    };
  });
}

export function analyzePerformance(state) {
  const closed = state.closedTrades || [];
  const overall = {
    ...calcStrategyMetrics(closed),
    maxDrawdownPct: calcMaxDrawdownPct(state.equityCurve),
  };

  const baseStrategies = ['nfi_x8', 'trading_agents', 'jesse_trend'];
  const strategyLeaderboard = baseStrategies.map((id) => {
    const trades = closed.filter((t) => (t.leadStrategy || t.strategy) === id);
    const metrics = calcStrategyMetrics(trades);
    // Composite profitability score for ranking & weighting
    const composite =
      trades.length > 0
        ? round(
            Math.max(
              5,
              metrics.winRate * 0.4 +
                Math.min(metrics.profitFactor, 3.5) * 18 +
                clamp(metrics.expectancyPct * 12, -20, 30)
            ),
            1
          )
        : 0;
    return {
      id,
      ...STRATEGY_META[id],
      ...metrics,
      compositeScore: composite,
      weight: round((state.strategyWeights?.[id] ?? 0.33) * 100, 1),
    };
  }).sort((a, b) => b.compositeScore - a.compositeScore);

  const rsiBuckets = ['<35', '35-55', '55-70', '>70'];
  const rsiAttribution = bucketAttribution(
    closed,
    (t) => {
      const r = t.entryRsi ?? 50;
      if (r < 35) return '<35';
      if (r < 55) return '35-55';
      if (r <= 70) return '55-70';
      return '>70';
    },
    rsiBuckets
  );

  const adxBuckets = ['<20', '20-35', '>35'];
  const adxAttribution = bucketAttribution(
    closed,
    (t) => {
      const a = t.entryAdx ?? 22;
      if (a < 20) return '<20';
      if (a <= 35) return '20-35';
      return '>35';
    },
    adxBuckets
  );

  const bestStrategy = strategyLeaderboard.find((s) => s.totalTrades > 0) || strategyLeaderboard[0];
  const ongoingDiagnostics = analyzeOngoingTrades(state.openPositions);

  // Average MFE/MAE for winners and losers
  const winTrades = closed.filter((t) => t.pnl > 0);
  const avgMfeWin = winTrades.length
    ? round(winTrades.reduce((s, t) => s + (t.mfePct ?? Math.max(0, t.pnlPct)), 0) / winTrades.length, 2)
    : 0;
  const avgGiveBack = closed.length
    ? round(
        closed.reduce((s, t) => s + Math.max(0, (t.mfePct ?? Math.max(0, t.pnlPct)) - t.pnlPct), 0) / closed.length,
        2
      )
    : 0;

  return {
    overall,
    strategyLeaderboard,
    bestStrategyId: bestStrategy?.id || 'nfi_x8',
    bestStrategyName: bestStrategy?.name || 'NostalgiaForInfinity X8',
    rsiAttribution,
    adxAttribution,
    ongoingDiagnostics,
    avgMfeWin,
    avgGiveBack,
    analyzedAt: Date.now(),
  };
}

/**
 * Re-analyze past & ongoing trades, update weights & parameters,
 * protect ongoing positions, and append a GenerationRecord.
 */
export function learnAndApply(state, trigger = 'manual') {
  const closed = state.closedTrades || [];
  const analytics = analyzePerformance(state);
  const beforeParams = { ...state.activeParams };
  const beforeWeights = { ...state.strategyWeights };
  const findings = [];
  const changes = [];
  const protectedPositions = [];

  // 1. Protect ongoing positions based on live diagnostics
  for (const diag of analytics.ongoingDiagnostics) {
    const pos = state.openPositions.find((p) => p.id === diag.positionId);
    if (!pos) continue;

    if (diag.action === 'TIGHTEN_TSL') {
      const tightenOffset = Math.max(0.55, (state.activeParams.trailingOffsetPct || 1.1) * 0.65);
      const newStop =
        pos.side === 'LONG'
          ? pos.currentPrice * (1 - tightenOffset / 100)
          : pos.currentPrice * (1 + tightenOffset / 100);
      const improved = pos.side === 'LONG' ? newStop > pos.stopLoss : newStop < pos.stopLoss;
      if (improved) {
        pos.stopLoss = newStop;
        pos.trailingStop = newStop;
        pos.trailingArmed = true;
        protectedPositions.push(`${pos.name}: TSL tightened (${diag.message})`);
      }
    } else if (diag.action === 'MOVE_SL_BREAKEVEN') {
      const bePrice = pos.side === 'LONG' ? pos.entryPrice * 1.0015 : pos.entryPrice * 0.9985;
      const improved = pos.side === 'LONG' ? bePrice > pos.stopLoss : bePrice < pos.stopLoss;
      if (improved) {
        pos.stopLoss = bePrice;
        pos.trailingStop = bePrice;
        pos.trailingArmed = true;
        protectedPositions.push(`${pos.name}: SL moved to breakeven.`);
      }
    }
  }

  if (protectedPositions.length > 0) {
    findings.push(`Protected ${protectedPositions.length} open position(s) from live MFE/momentum diagnostics.`);
    changes.push(...protectedPositions);
  }

  // 2. If enough closed trades, optimize weights & parameters
  if (closed.length >= 3) {
    const rawScores = {};
    let totalRaw = 0;
    for (const st of analytics.strategyLeaderboard) {
      const base = st.totalTrades > 0 ? Math.max(8, st.compositeScore) : 22;
      rawScores[st.id] = base;
      totalRaw += base;
    }

    const newWeights = {};
    let sumBounded = 0;
    for (const id of ['nfi_x8', 'trading_agents', 'jesse_trend']) {
      // Keep minimum 14% exploration weight so agents keep learning
      newWeights[id] = clamp(rawScores[id] / totalRaw, 0.14, 0.65);
      sumBounded += newWeights[id];
    }
    for (const id of Object.keys(newWeights)) {
      newWeights[id] = round(newWeights[id] / sumBounded, 3);
    }

    state.strategyWeights = newWeights;
    const leader = analytics.strategyLeaderboard[0];
    findings.push(
      `Most profitable agent: ${leader.name} (Win Rate ${leader.winRate}%, PF ${leader.profitFactor}, Expectancy ${leader.expectancyPct}%).`
    );
    changes.push(
      `Ensemble weights updated: NFI-X8 ${round(newWeights.nfi_x8 * 100, 0)}%, TradingAgents ${round(newWeights.trading_agents * 100, 0)}%, Jesse ${round(newWeights.jesse_trend * 100, 0)}%.`
    );

    // 3. Optimize ADX threshold from regime attribution
    const lowAdx = analytics.adxAttribution.find((b) => b.label === '<20');
    const highAdx = analytics.adxAttribution.find((b) => b.label === '20-35' || b.label === '>35');
    if (lowAdx && lowAdx.trades >= 2 && lowAdx.avgPnlPct < -0.3) {
      const next = Math.min(30, state.activeParams.minAdx + 3);
      if (next !== state.activeParams.minAdx) {
        state.activeParams.minAdx = next;
        findings.push(`ADX <20 regime lost avg ${lowAdx.avgPnlPct}% across ${lowAdx.trades} trades.`);
        changes.push(`minAdx raised ${beforeParams.minAdx} → ${next} to filter sideways chop.`);
      }
    } else if (highAdx && analytics.overall.winRate >= 58 && state.activeParams.minAdx > 18) {
      const next = Math.max(18, state.activeParams.minAdx - 1);
      if (next !== state.activeParams.minAdx) {
        state.activeParams.minAdx = next;
        changes.push(`minAdx eased ${beforeParams.minAdx} → ${next} to catch trends earlier.`);
      }
    }

    // 4. Optimize RSI ceiling from attribution
    const overbought = analytics.rsiAttribution.find((b) => b.label === '>70');
    if (overbought && overbought.trades >= 2 && overbought.winRate < 45) {
      const next = Math.max(58, state.activeParams.rsiBuyCeiling - 4);
      if (next !== state.activeParams.rsiBuyCeiling) {
        state.activeParams.rsiBuyCeiling = next;
        findings.push(`RSI >70 entries had low win rate (${overbought.winRate}%).`);
        changes.push(`rsiBuyCeiling lowered ${beforeParams.rsiBuyCeiling} → ${next}.`);
      }
    }

    // 5. Optimize Trailing Stop & TP/SL from MFE give-back & win rate
    if (analytics.avgGiveBack >= 1.3 && state.activeParams.trailingOffsetPct > 0.7) {
      const next = round(Math.max(0.7, state.activeParams.trailingOffsetPct - 0.15), 2);
      if (next !== state.activeParams.trailingOffsetPct) {
        state.activeParams.trailingOffsetPct = next;
        findings.push(`Average profit give-back was ${analytics.avgGiveBack}% before exit.`);
        changes.push(`trailingOffsetPct tightened ${beforeParams.trailingOffsetPct}% → ${next}%.`);
      }
    }

    if (analytics.avgMfeWin >= state.activeParams.tpPct * 0.9 && analytics.overall.winRate >= 55) {
      const nextTp = round(Math.min(9.5, state.activeParams.tpPct + 0.5), 2);
      if (nextTp !== state.activeParams.tpPct) {
        state.activeParams.tpPct = nextTp;
        findings.push(`Winners averaged MFE +${analytics.avgMfeWin}% — expanding Take Profit target.`);
        changes.push(`tpPct raised ${beforeParams.tpPct}% → ${nextTp}%.`);
      }
    }

    if (analytics.overall.profitFactor < 1.15 && state.activeParams.minConviction < 72) {
      const nextConv = Math.min(72, state.activeParams.minConviction + 3);
      state.activeParams.minConviction = nextConv;
      changes.push(`minConviction tightened ${beforeParams.minConviction}% → ${nextConv}% (selective mode).`);
    } else if (analytics.overall.profitFactor >= 1.8 && state.activeParams.minConviction > 54) {
      const nextConv = Math.max(54, state.activeParams.minConviction - 2);
      state.activeParams.minConviction = nextConv;
      changes.push(`minConviction tuned ${beforeParams.minConviction}% → ${nextConv}% for compounding.`);
    }

    // Risk per trade adaptation (defensive when PF < 1, gradual scale when PF > 1.7)
    if (analytics.overall.profitFactor < 1.0 && state.activeParams.riskPerTradePct > 0.8) {
      const nextRisk = round(Math.max(0.8, state.activeParams.riskPerTradePct - 0.25), 2);
      state.activeParams.riskPerTradePct = nextRisk;
      changes.push(`riskPerTradePct reduced defensively ${beforeParams.riskPerTradePct}% → ${nextRisk}%.`);
    } else if (analytics.overall.profitFactor >= 1.75 && state.activeParams.riskPerTradePct < 2.2) {
      const nextRisk = round(Math.min(2.2, state.activeParams.riskPerTradePct + 0.2), 2);
      state.activeParams.riskPerTradePct = nextRisk;
      changes.push(`riskPerTradePct scaled cautiously ${beforeParams.riskPerTradePct}% → ${nextRisk}%.`);
    }
  } else {
    findings.push('Insufficient closed trades (<3). Protected active positions and kept baseline parameters.');
    if (changes.length === 0) {
      changes.push('Run "Walk-Forward Sim" or wait for more live trades to improve weight optimization.');
    }
  }

  const nextGen = (state.generations?.length || 0) + 1;
  const record = {
    generation: nextGen,
    trigger,
    createdAt: Date.now(),
    totalTradesAnalyzed: closed.length,
    openPositionsAnalyzed: state.openPositions.length,
    winRateAtLearn: analytics.overall.winRate,
    profitFactorAtLearn: analytics.overall.profitFactor,
    bestStrategyId: analytics.bestStrategyId,
    bestStrategyName: analytics.bestStrategyName,
    beforeParams,
    afterParams: { ...state.activeParams },
    beforeWeights,
    afterWeights: { ...state.strategyWeights },
    findings,
    changes,
  };

  state.generations = [record, ...(state.generations || [])].slice(0, 20);
  return { record, analytics: analyzePerformance(state) };
}
