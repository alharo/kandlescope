import { DEFAULT_PARAMS, DEFAULT_WEIGHTS, STRATEGY_META } from './tradingAgents.mjs';

export const ALLOWED_EXCHANGES = ['BINANCE', 'BYBIT', 'OKX', 'COINBASE', 'KUCOIN', 'ALL'];
export const ALLOWED_QUOTES = ['USDT', 'USD', 'BTC', 'ALL'];
export const ALLOWED_DIRECTIONS = ['BOTH', 'LONG_ONLY', 'SHORT_ONLY'];

export const DEFAULT_ENGINE_SETTINGS = {
  autoTrade: true,
  autoLearn: true,
  autoLearnEvery: 5,
  activeStrategy: 'adaptive_meta',
  tickIntervalMs: 8000,
  tradeDirection: 'BOTH',
  maxEntriesPerTick: 2,
  scanExchange: 'BINANCE',
  scanQuote: 'USDT',
  enableMomentumDecayExit: true,
};

export const SETTINGS_PRESETS = {
  conservative: {
    id: 'conservative',
    name: 'Conservative',
    description: 'Long-only, strict ADX & conviction filters, tighter risk & drawdown control.',
    engine: {
      tradeDirection: 'LONG_ONLY',
      maxEntriesPerTick: 1,
      tickIntervalMs: 12000,
      autoLearnEvery: 5,
      enableMomentumDecayExit: true,
    },
    activeParams: {
      ...DEFAULT_PARAMS,
      minAdx: 25,
      rsiBuyCeiling: 64,
      rsiOversoldDip: 36,
      minConviction: 66,
      minVolumeUsd: 5000000,
      tpPct: 4.0,
      slPct: 1.8,
      trailingArmPct: 1.4,
      trailingOffsetPct: 0.85,
      riskPerTradePct: 0.8,
      maxAllocationPct: 12,
      maxVolatilityD: 11,
      maxOpenPositions: 4,
    },
    strategyWeights: {
      nfi_x8: 0.4,
      trading_agents: 0.4,
      jesse_trend: 0.2,
    },
  },
  balanced: {
    id: 'balanced',
    name: 'Balanced',
    description: 'Default adaptive configuration balancing conviction, frequency, and R:R.',
    engine: {
      ...DEFAULT_ENGINE_SETTINGS,
    },
    activeParams: {
      ...DEFAULT_PARAMS,
    },
    strategyWeights: {
      ...DEFAULT_WEIGHTS,
    },
  },
  aggressive: {
    id: 'aggressive',
    name: 'Aggressive',
    description: 'Both sides, relaxed filters, wider targets & larger position sizing.',
    engine: {
      tradeDirection: 'BOTH',
      maxEntriesPerTick: 3,
      tickIntervalMs: 6000,
      autoLearnEvery: 5,
      enableMomentumDecayExit: true,
    },
    activeParams: {
      ...DEFAULT_PARAMS,
      minAdx: 16,
      rsiBuyCeiling: 74,
      rsiOversoldDip: 44,
      minConviction: 50,
      minVolumeUsd: 1000000,
      tpPct: 7.5,
      slPct: 3.0,
      trailingArmPct: 2.4,
      trailingOffsetPct: 1.5,
      riskPerTradePct: 2.4,
      maxAllocationPct: 24,
      maxVolatilityD: 24,
      maxOpenPositions: 10,
    },
    strategyWeights: {
      nfi_x8: 0.3,
      trading_agents: 0.35,
      jesse_trend: 0.35,
    },
  },
  scalper: {
    id: 'scalper',
    name: 'Scalper',
    description: 'Fast 5s scans, quick TP/SL & tight trailing stops for intraday swings.',
    engine: {
      tradeDirection: 'BOTH',
      maxEntriesPerTick: 2,
      tickIntervalMs: 5000,
      autoLearnEvery: 4,
      enableMomentumDecayExit: true,
    },
    activeParams: {
      ...DEFAULT_PARAMS,
      minAdx: 18,
      rsiBuyCeiling: 72,
      rsiOversoldDip: 42,
      minConviction: 54,
      minVolumeUsd: 3000000,
      tpPct: 2.5,
      slPct: 1.3,
      trailingArmPct: 1.0,
      trailingOffsetPct: 0.6,
      riskPerTradePct: 1.2,
      maxAllocationPct: 16,
      maxVolatilityD: 18,
      maxOpenPositions: 8,
    },
    strategyWeights: {
      nfi_x8: 0.45,
      trading_agents: 0.25,
      jesse_trend: 0.3,
    },
  },
};

export function getDefaultSettingsPayload() {
  return {
    ...DEFAULT_ENGINE_SETTINGS,
    activeParams: { ...DEFAULT_PARAMS },
    strategyWeights: { ...DEFAULT_WEIGHTS },
  };
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function toFiniteNumber(val) {
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

export function normalizeWeights(rawWeights = {}) {
  const nfi = Math.max(0, toFiniteNumber(rawWeights.nfi_x8) ?? 0);
  const ta = Math.max(0, toFiniteNumber(rawWeights.trading_agents) ?? 0);
  const jesse = Math.max(0, toFiniteNumber(rawWeights.jesse_trend) ?? 0);
  const total = nfi + ta + jesse;

  if (total <= 0) {
    return { ...DEFAULT_WEIGHTS };
  }

  const wNfi = round(nfi / total, 3);
  const wTa = round(ta / total, 3);
  const wJesse = round(Math.max(0, 1 - wNfi - wTa), 3);

  return {
    nfi_x8: wNfi,
    trading_agents: wTa,
    jesse_trend: wJesse,
  };
}

const PARAM_RULES = {
  minAdx: { min: 10, max: 45, int: true },
  rsiBuyCeiling: { min: 50, max: 85, int: true },
  rsiOversoldDip: { min: 20, max: 55, int: true },
  minConviction: { min: 40, max: 90, int: true },
  minVolumeUsd: { min: 100000, max: 100000000, int: true },
  tpPct: { min: 1.0, max: 25.0, dp: 2 },
  slPct: { min: 0.5, max: 12.0, dp: 2 },
  trailingArmPct: { min: 0.5, max: 10.0, dp: 2 },
  trailingOffsetPct: { min: 0.3, max: 5.0, dp: 2 },
  riskPerTradePct: { min: 0.25, max: 5.0, dp: 2 },
  maxAllocationPct: { min: 5, max: 50, dp: 1 },
  maxVolatilityD: { min: 3, max: 40, dp: 1 },
  maxOpenPositions: { min: 1, max: 12, int: true },
};

export function applyConfigPatch(state, patch = {}) {
  const prevTick = state.tickIntervalMs;
  const changedKeys = [];

  if (!state.activeParams || typeof state.activeParams !== 'object') {
    state.activeParams = { ...DEFAULT_PARAMS };
  }
  if (!state.strategyWeights || typeof state.strategyWeights !== 'object') {
    state.strategyWeights = { ...DEFAULT_WEIGHTS };
  }

  if (patch.resetDefaults === true) {
    Object.assign(state, DEFAULT_ENGINE_SETTINGS);
    state.activeParams = { ...DEFAULT_PARAMS };
    state.strategyWeights = { ...DEFAULT_WEIGHTS };
    changedKeys.push('resetDefaults');
  }

  if (typeof patch.preset === 'string' && SETTINGS_PRESETS[patch.preset]) {
    const preset = SETTINGS_PRESETS[patch.preset];
    Object.assign(state, preset.engine);
    state.activeParams = { ...DEFAULT_PARAMS, ...preset.activeParams };
    state.strategyWeights = normalizeWeights(preset.strategyWeights);
    changedKeys.push(`preset:${patch.preset}`);
  }

  if (typeof patch.autoTrade === 'boolean') {
    state.autoTrade = patch.autoTrade;
    changedKeys.push('autoTrade');
  }
  if (typeof patch.autoLearn === 'boolean') {
    state.autoLearn = patch.autoLearn;
    changedKeys.push('autoLearn');
  }
  if (patch.autoLearnEvery !== undefined) {
    const n = toFiniteNumber(patch.autoLearnEvery);
    if (n !== null) {
      state.autoLearnEvery = Math.round(clamp(n, 2, 25));
      changedKeys.push('autoLearnEvery');
    }
  }
  if (typeof patch.activeStrategy === 'string' && STRATEGY_META[patch.activeStrategy]) {
    state.activeStrategy = patch.activeStrategy;
    changedKeys.push('activeStrategy');
  }
  if (patch.tickIntervalMs !== undefined) {
    const n = toFiniteNumber(patch.tickIntervalMs);
    if (n !== null) {
      state.tickIntervalMs = Math.round(clamp(n, 4000, 60000));
      changedKeys.push('tickIntervalMs');
    }
  }
  if (typeof patch.tradeDirection === 'string' && ALLOWED_DIRECTIONS.includes(patch.tradeDirection)) {
    state.tradeDirection = patch.tradeDirection;
    changedKeys.push('tradeDirection');
  }
  if (patch.maxEntriesPerTick !== undefined) {
    const n = toFiniteNumber(patch.maxEntriesPerTick);
    if (n !== null) {
      state.maxEntriesPerTick = Math.round(clamp(n, 1, 5));
      changedKeys.push('maxEntriesPerTick');
    }
  }
  if (typeof patch.scanExchange === 'string') {
    const ex = patch.scanExchange.toUpperCase();
    if (ALLOWED_EXCHANGES.includes(ex)) {
      state.scanExchange = ex;
      changedKeys.push('scanExchange');
    }
  }
  if (typeof patch.scanQuote === 'string') {
    const q = patch.scanQuote.toUpperCase();
    if (ALLOWED_QUOTES.includes(q)) {
      state.scanQuote = q;
      changedKeys.push('scanQuote');
    }
  }
  if (typeof patch.enableMomentumDecayExit === 'boolean') {
    state.enableMomentumDecayExit = patch.enableMomentumDecayExit;
    changedKeys.push('enableMomentumDecayExit');
  }

  // Backward-compatible top-level maxOpenPositions
  if (patch.maxOpenPositions !== undefined) {
    const n = toFiniteNumber(patch.maxOpenPositions);
    if (n !== null) {
      state.activeParams.maxOpenPositions = Math.round(clamp(n, 1, 12));
      changedKeys.push('activeParams.maxOpenPositions');
    }
  }

  if (patch.activeParams && typeof patch.activeParams === 'object') {
    for (const [key, rule] of Object.entries(PARAM_RULES)) {
      if (patch.activeParams[key] === undefined) continue;
      const n = toFiniteNumber(patch.activeParams[key]);
      if (n === null) continue;
      const clamped = clamp(n, rule.min, rule.max);
      state.activeParams[key] = rule.int ? Math.round(clamped) : round(clamped, rule.dp ?? 2);
      changedKeys.push(`activeParams.${key}`);
    }
  }

  if (patch.strategyWeights && typeof patch.strategyWeights === 'object') {
    state.strategyWeights = normalizeWeights(patch.strategyWeights);
    changedKeys.push('strategyWeights');
  }

  return {
    tickIntervalChanged: state.tickIntervalMs !== prevTick,
    changedKeys,
  };
}
