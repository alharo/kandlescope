import { scanTradingView, fetchSpecificTickers } from '../../server/services/tradingview.mjs';
import {
  DEFAULT_PARAMS,
  DEFAULT_WEIGHTS,
  STRATEGY_META,
  evaluateCoin,
  isStablecoinPair,
} from '../../server/engine/tradingAgents.mjs';
import { analyzePerformance, learnAndApply } from '../../server/engine/learningEngine.mjs';
import {
  DEFAULT_ENGINE_SETTINGS,
  SETTINGS_PRESETS,
  getDefaultSettingsPayload,
  applyConfigPatch,
} from '../../server/engine/settings.mjs';
import {
  checkLearnApplyAccess,
  checkStrategyAccess,
  checkWalkForwardAccess,
  createNoncePayload,
  enforceStrategyAccess,
  formatPublicWalletState,
  refreshWalletSessionIfStale,
  resolveGateConfig,
  todayUtcKey,
  verifyWalletSignatureAndBalance,
} from '../../server/services/walletGate.mjs';
import {
  applyAlertConfigPatch,
  checkQuantAlertAccess,
  defaultAlertConfig,
  dispatchAlertNotification,
  formatPublicAlertConfig,
  normalizeAlertConfig,
} from '../../server/services/alertWebhook.mjs';
import {
  checkPulseSentimentAccess,
  fetchPulseSentiment,
} from '../../server/services/pulseSentiment.mjs';

const FEE_RATE = 0.001; // 0.10% taker fee
const SLIPPAGE_RATE = 0.0003; // 0.03% slippage
const INITIAL_BALANCE = 100000;
const KV_TTL_SECONDS = 2592000; // 30 days
const KV_CHECKPOINT_INTERVAL_MS = 300000; // 5 min checkpoint for routine scan ticks
const KV_LIMIT_COOLDOWN_MS = 600000; // 10 min cooldown after KV daily put() limit error
const SESSION_RE = /^[a-zA-Z0-9_-]{8,64}$/;

// In-isolate fallbacks when KV isn't bound or daily KV write quota is exceeded
const memoryStore = new Map();
const memoryUpdatedAt = new Map();
let kvWriteLimitedUntil = 0;
const tickLocks = new Map();
const lastCoinsBySession = new Map();

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function clampNotional(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function randomHex(byteLen = 12) {
  const bytes = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

function resolveSessionId(request) {
  const fromHeader = (request.headers.get('X-KS-Session') || '').trim();
  if (SESSION_RE.test(fromHeader)) return { sid: fromHeader, isNew: false };
  const fromCookie = (parseCookie(request.headers.get('Cookie'), 'ks_sid') || '').trim();
  if (SESSION_RE.test(fromCookie)) return { sid: fromCookie, isNew: false };
  return { sid: `ks_${randomHex(16)}`, isNew: true };
}

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,X-KS-Session',
    ...extra,
  };
}

function jsonResponse(status, data, { sid, setCookie = false, isHttps = true } = {}) {
  const headers = corsHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (setCookie && sid) {
    headers['Set-Cookie'] = `ks_sid=${encodeURIComponent(sid)}; Path=/; Max-Age=${KV_TTL_SECONDS}; SameSite=Lax${isHttps ? '; Secure' : ''}`;
  }
  return new Response(JSON.stringify(data), { status, headers });
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function isKvLimitError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('limit') || msg.includes('quota') || msg.includes('429') || msg.includes('exceeded');
}

function createStorage(env) {
  const db = env?.KANDLESCOPE_DB || null;
  const kv = env?.KANDLESCOPE_KV || null;
  return {
    d1Bound: Boolean(db),
    kvBound: Boolean(kv),
    isWriteLimited() {
      return !db && Date.now() < kvWriteLimitedUntil;
    },
    async get(key) {
      const now = Date.now();
      const cached = memoryStore.get(key);
      const cachedAt = memoryUpdatedAt.get(key) || 0;
      const isGlobal = key.startsWith('global:');

      // For global keys (like leaderboard), always read fresh from D1 so all browsers stay 100% in sync!
      if (!isGlobal && cached !== undefined && (!db && (!kv || now < kvWriteLimitedUntil) || now - cachedAt < KV_CHECKPOINT_INTERVAL_MS)) {
        try {
          return JSON.parse(cached);
        } catch {
          return null;
        }
      }

      if (db) {
        try {
          const row = await db.prepare('SELECT v FROM kv_store WHERE k = ?').bind(key).first();
          if (row && typeof row.v === 'string') {
            memoryStore.set(key, row.v);
            memoryUpdatedAt.set(key, now);
            return JSON.parse(row.v);
          }
        } catch (err) {
          console.warn('[D1 get fallback]', key, err?.message || err);
        }
      }

      // Seamless one-time read-through migration from legacy KV if key not yet in D1
      if (kv) {
        try {
          const val = await kv.get(key, { type: 'json' });
          if (val !== null && val !== undefined) {
            const serialized = JSON.stringify(val);
            memoryStore.set(key, serialized);
            memoryUpdatedAt.set(key, now);
            if (db) {
              db.prepare(
                'INSERT INTO kv_store (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at'
              )
                .bind(key, serialized, now)
                .run()
                .catch(() => {});
            }
            return val;
          }
        } catch (err) {
          console.warn('[KV get fallback]', key, err?.message || err);
        }
      }

      if (cached !== undefined) {
        try {
          return JSON.parse(cached);
        } catch {
          return null;
        }
      }
      return null;
    },
    async put(key, value, { memoryOnly = false } = {}) {
      const serialized = JSON.stringify(value);
      const now = Date.now();
      memoryStore.set(key, serialized);
      memoryUpdatedAt.set(key, now);

      if (memoryOnly) {
        return { persisted: false, limited: false };
      }

      if (db) {
        try {
          await db
            .prepare(
              'INSERT INTO kv_store (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at'
            )
            .bind(key, serialized, now)
            .run();
          return { persisted: true, limited: false };
        } catch (err) {
          console.warn('[D1 put error — using in-memory fallback]', key, err?.message || err);
          return { persisted: false, limited: false };
        }
      }

      if (!kv || now < kvWriteLimitedUntil) {
        return { persisted: false, limited: now < kvWriteLimitedUntil };
      }
      try {
        await kv.put(key, serialized, { expirationTtl: KV_TTL_SECONDS });
        return { persisted: true, limited: false };
      } catch (err) {
        if (isKvLimitError(err)) {
          kvWriteLimitedUntil = now + KV_LIMIT_COOLDOWN_MS;
          console.warn('[KV put limit exceeded — using in-memory fallback for 10m]', key);
          return { persisted: false, limited: true };
        }
        console.warn('[KV put error — using in-memory fallback]', key, err?.message || err);
        return { persisted: false, limited: false };
      }
    },
    async delete(key) {
      memoryStore.delete(key);
      memoryUpdatedAt.delete(key);
      if (db) {
        try {
          await db.prepare('DELETE FROM kv_store WHERE k = ?').bind(key).run();
        } catch (err) {
          console.warn('[D1 delete fallback]', key, err?.message || err);
        }
      }
      if (kv && Date.now() >= kvWriteLimitedUntil) {
        try {
          await kv.delete(key);
        } catch (err) {
          if (isKvLimitError(err)) {
            kvWriteLimitedUntil = Date.now() + KV_LIMIT_COOLDOWN_MS;
          }
          console.warn('[KV delete fallback]', key, err?.message || err);
        }
      }
    },
  };
}

function defaultAuth() {
  return {
    googleClientId: '',
    activeUser: null,
  };
}

function normalizeAuth(raw) {
  if (!raw || typeof raw !== 'object') return defaultAuth();
  const activeUser = raw.activeUser?.provider === 'google' ? raw.activeUser : null;
  return {
    googleClientId: typeof raw.googleClientId === 'string' ? raw.googleClientId.trim() : '',
    activeUser,
  };
}

function getEffectiveClientId(auth, env) {
  return (env?.GOOGLE_CLIENT_ID || '').trim() || (auth?.googleClientId || '').trim();
}

function getPublicAuth(auth, env) {
  return {
    googleClientId: getEffectiveClientId(auth, env),
    clientIdManagedByEnv: Boolean((env?.GOOGLE_CLIENT_ID || '').trim()),
    activeUser: auth?.activeUser || null,
  };
}

function createInitialState() {
  return {
    initialBalance: INITIAL_BALANCE,
    cash: INITIAL_BALANCE,
    equity: INITIAL_BALANCE,
    realizedPnl: 0,
    unrealizedPnl: 0,
    ...DEFAULT_ENGINE_SETTINGS,
    tickCount: 0,
    lastTickAt: null,
    lastSource: 'init',
    lastTotalMarketCount: 0,
    lastWarning: null,
    activeParams: { ...DEFAULT_PARAMS },
    strategyWeights: { ...DEFAULT_WEIGHTS },
    openPositions: [],
    closedTrades: [],
    equityCurve: [{ t: Date.now(), equity: INITIAL_BALANCE, realized: 0 }],
    eventLog: [
      {
        id: uid('evt'),
        t: Date.now(),
        type: 'SCAN',
        ticker: 'SYSTEM',
        message: 'Paper Trading Engine initialized with $100,000 USDT & 3 GitHub agent architectures.',
      },
    ],
    pipelineSnapshots: [],
    generations: [],
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') return createInitialState();
  return {
    ...createInitialState(),
    ...raw,
    activeParams: { ...DEFAULT_PARAMS, ...(raw.activeParams || {}) },
    strategyWeights: { ...DEFAULT_WEIGHTS, ...(raw.strategyWeights || {}) },
  };
}

function getPublicState(state) {
  return {
    ...state,
    analytics: analyzePerformance(state),
    strategiesMeta: STRATEGY_META,
    presets: SETTINGS_PRESETS,
    defaultSettings: getDefaultSettingsPayload(),
  };
}

function pushEvent(state, type, ticker, message, meta = {}) {
  state.eventLog.unshift({
    id: uid('evt'),
    t: Date.now(),
    type,
    ticker,
    message,
    meta,
  });
  if (state.eventLog.length > 80) {
    state.eventLog = state.eventLog.slice(0, 80);
  }
}

function recomputeEquity(state) {
  let positionsValue = 0;
  let unrealized = 0;
  for (const pos of state.openPositions) {
    const rawPnl =
      pos.side === 'LONG'
        ? (pos.currentPrice - pos.entryPrice) * pos.qty
        : (pos.entryPrice - pos.currentPrice) * pos.qty;
    const clampedPnl = Math.max(-pos.notional, rawPnl);
    pos.unrealizedPnl = round(clampedPnl, 2);
    pos.unrealizedPnlPct = pos.notional > 0 ? round((clampedPnl / pos.notional) * 100, 2) : 0;
    positionsValue += Math.max(0, pos.notional + clampedPnl);
    unrealized += clampedPnl;
  }
  state.unrealizedPnl = round(unrealized, 2);
  state.equity = round(Math.max(0, state.cash + positionsValue), 2);
  state.equityCurve.push({
    t: Date.now(),
    equity: state.equity,
    realized: round(state.realizedPnl, 2),
  });
  if (state.equityCurve.length > 160) {
    state.equityCurve = state.equityCurve.slice(-160);
  }
}

async function openPositionFromEval(state, coin, ev, sourceLabel = 'AUTO') {
  const { trader } = ev;
  const side = trader.side === 'SHORT' ? 'SHORT' : 'LONG';
  const notional = Math.min(trader.allocationUsd || 5000, state.cash * 0.92);
  if (notional < 200) {
    return { ok: false, error: 'Insufficient cash balance to open a new position.' };
  }
  if (state.openPositions.some((p) => p.ticker === coin.ticker)) {
    return { ok: false, error: `Position for ${coin.name} is already open.` };
  }

  const fillPrice = side === 'LONG' ? coin.close * (1 + SLIPPAGE_RATE) : coin.close * (1 - SLIPPAGE_RATE);
  const fee = round(notional * FEE_RATE, 2);
  const qty = notional / fillPrice;

  const pos = {
    id: uid('pos'),
    ticker: coin.ticker,
    name: coin.name,
    exchange: coin.exchange,
    side,
    strategy: ev.activeStrategy,
    leadStrategy: ev.leadStrategy,
    sourceLabel,
    entryPrice: fillPrice,
    currentPrice: coin.close,
    qty,
    notional: round(notional, 2),
    entryFee: fee,
    stopLoss: trader.stopLoss,
    takeProfit: trader.takeProfit,
    trailingStop: null,
    trailingArmed: false,
    trailingArmPct: trader.trailingArmPct ?? state.activeParams.trailingArmPct,
    trailingOffsetPct: trader.trailingOffsetPct ?? state.activeParams.trailingOffsetPct,
    highWaterMark: coin.close,
    lowWaterMark: coin.close,
    mfePct: 0,
    maePct: 0,
    unrealizedPnl: 0,
    unrealizedPnlPct: 0,
    entryRsi: coin.rsi,
    entryAdx: coin.adx1h,
    entryRecommendAll: coin.recommendAll,
    currentRecommendAll: coin.recommendAll,
    entryConviction: ev.conviction,
    entryReason: ev.verdictReason,
    openedAt: Date.now(),
    priceHistory: [{ t: Date.now(), p: coin.close }],
  };

  state.cash = round(state.cash - notional - fee, 2);
  state.openPositions.push(pos);
  recomputeEquity(state);
  pushEvent(
    state,
    side === 'LONG' ? 'OPEN_LONG' : 'OPEN_SHORT',
    coin.name,
    `${sourceLabel === 'MANUAL' ? '[Manual] ' : ''}${side} ${coin.name} @ ${fillPrice.toPrecision(6)} ($${round(notional, 0).toLocaleString('en-US')}) via ${STRATEGY_META[ev.leadStrategy]?.name || ev.leadStrategy}`,
    { conviction: ev.conviction, rr: trader.rrRatio }
  );
  return { ok: true, position: pos };
}

async function closePosition(state, positionId, exitPriceOverride = null, exitReason = 'MANUAL_CLOSE') {
  const idx = state.openPositions.findIndex((p) => p.id === positionId);
  if (idx === -1) return { ok: false, error: 'Position not found.' };
  const pos = state.openPositions[idx];
  const baseExit = exitPriceOverride ?? pos.currentPrice;
  const fillExit =
    pos.side === 'LONG' ? baseExit * (1 - SLIPPAGE_RATE) : baseExit * (1 + SLIPPAGE_RATE);
  const exitNotional = pos.qty * fillExit;
  const exitFee = round(exitNotional * FEE_RATE, 2);
  const grossPnl =
    pos.side === 'LONG'
      ? (fillExit - pos.entryPrice) * pos.qty
      : (pos.entryPrice - fillExit) * pos.qty;
  const rawProceeds = pos.notional + grossPnl - exitFee;
  const liquidated = rawProceeds < 0;
  const proceeds = Math.max(0, rawProceeds);
  const effectiveReason = liquidated ? 'LIQUIDATED' : exitReason;
  const netPnl = round(proceeds - pos.notional - (pos.entryFee || 0), 2);
  const pnlPct = pos.notional > 0 ? round((netPnl / pos.notional) * 100, 2) : 0;

  state.openPositions.splice(idx, 1);
  state.cash = round(Math.max(0, state.cash + proceeds), 2);
  state.realizedPnl = round(state.realizedPnl + netPnl, 2);

  const closed = {
    id: pos.id,
    ticker: pos.ticker,
    name: pos.name,
    exchange: pos.exchange,
    side: pos.side,
    strategy: pos.strategy,
    leadStrategy: pos.leadStrategy || pos.strategy,
    entryPrice: pos.entryPrice,
    exitPrice: fillExit,
    notional: pos.notional,
    fees: round((pos.entryFee || 0) + exitFee, 2),
    pnl: netPnl,
    pnlPct,
    mfePct: round(pos.mfePct || 0, 2),
    maePct: round(pos.maePct || 0, 2),
    entryRsi: pos.entryRsi,
    entryAdx: pos.entryAdx,
    entryRecommendAll: pos.entryRecommendAll,
    entryConviction: pos.entryConviction,
    exitReason: effectiveReason,
    openedAt: pos.openedAt,
    closedAt: Date.now(),
  };

  state.closedTrades.unshift(closed);
  if (state.closedTrades.length > 250) {
    state.closedTrades = state.closedTrades.slice(0, 250);
  }

  recomputeEquity(state);
  const eventType =
    effectiveReason === 'TAKE_PROFIT'
      ? 'TP_HIT'
      : effectiveReason === 'TRAILING_STOP' || effectiveReason === 'STOP_LOSS' || effectiveReason === 'LIQUIDATED'
      ? 'SL_HIT'
      : 'AGENT_EXIT';
  const sign = netPnl >= 0 ? '+' : '';
  pushEvent(
    state,
    eventType,
    pos.name,
    `Close ${pos.side} ${pos.name} (${effectiveReason}) → ${sign}$${netPnl} (${sign}${pnlPct}%)`
  );

  const learnEvery = Math.max(2, state.autoLearnEvery || 5);
  if (state.autoLearn && state.closedTrades.length > 0 && state.closedTrades.length % learnEvery === 0) {
    const { record } = learnAndApply(state, 'auto');
    pushEvent(
      state,
      'LEARN_APPLIED',
      'AI-LEARN',
      `Auto-Learn Gen #${record.generation}: Best ${record.bestStrategyName}. ${record.changes[0] || ''}`
    );
  }

  return { ok: true, trade: closed };
}

function tightenTrailingStop(state, positionId) {
  const pos = state.openPositions.find((p) => p.id === positionId);
  if (!pos) return { ok: false, error: 'Position not found.' };
  const offset = Math.max(0.5, (state.activeParams.trailingOffsetPct || 1.1) * 0.6);
  const nextStop =
    pos.side === 'LONG' ? pos.currentPrice * (1 - offset / 100) : pos.currentPrice * (1 + offset / 100);
  pos.stopLoss = nextStop;
  pos.trailingStop = nextStop;
  pos.trailingArmed = true;
  pushEvent(
    state,
    'TRAIL_RAISED',
    pos.name,
    `Trailing Stop for ${pos.name} tightened to ${nextStop.toPrecision(6)} (-${round(offset, 2)}% buffer).`
  );
  return { ok: true, position: pos };
}

async function runTick(sid, state, auth, manual = false) {
  const lockKey = `${sid}:${auth?.activeUser?.id || 'default'}`;
  if (tickLocks.get(lockKey)) return false;
  tickLocks.set(lockKey, true);
  try {
    const scanRes = await scanTradingView({
      exchange: state.scanExchange || 'BINANCE',
      quote: state.scanQuote || 'USDT',
      sortBy: 'Value.Traded',
      sortOrder: 'desc',
      page: 1,
      limit: 60,
      bypassCache: manual,
    });

    state.tickCount += 1;
    state.lastTickAt = Date.now();
    state.lastSource = scanRes.source;
    if (!state.lastTotalMarketCount || state.lastTotalMarketCount < scanRes.totalCount) {
      state.lastTotalMarketCount = scanRes.totalCount;
    }
    state.lastWarning = scanRes.warning || null;

    const isLiveFeed = scanRes.source !== 'offline_sim';
    const coinMap = new Map();
    const coinByName = new Map();
    for (const c of scanRes.coins) {
      coinMap.set(c.ticker, c);
      coinByName.set(String(c.name || '').toUpperCase(), c);
    }
    const minPreVol = Math.min(1000000, state.activeParams.minVolumeUsd || 1000000);
    const tradableCoins = scanRes.coins.filter((c) => !isStablecoinPair(c) && c.quoteVolume >= minPreVol);
    const lastCoins = tradableCoins.length > 0 ? tradableCoins : scanRes.coins;
    lastCoinsBySession.set(sid, lastCoins);

    if (isLiveFeed) {
      const missingTickers = state.openPositions
        .filter((p) => !coinMap.has(p.ticker) && !coinByName.has(String(p.name || '').toUpperCase()))
        .map((p) => p.ticker);
      if (missingTickers.length > 0) {
        const extra = await fetchSpecificTickers(missingTickers);
        for (const [k, v] of extra.entries()) {
          coinMap.set(k, v);
          coinByName.set(String(v.name || '').toUpperCase(), v);
        }
      }

      const toClose = [];
      for (const pos of state.openPositions) {
        const live = coinMap.get(pos.ticker) || coinByName.get(String(pos.name || '').toUpperCase());
        if (!live || !Number.isFinite(live.close) || live.close <= 0 || live.isOfflineSim) continue;

        const refPrice = pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice;
        const jumpRatio = refPrice > 0 ? Math.abs(live.close - refPrice) / refPrice : 0;
        if (jumpRatio > 0.35) {
          pushEvent(
            state,
            'SCAN',
            pos.name,
            `Ignored anomalous ${round(jumpRatio * 100, 1)}% single-tick price jump on ${pos.name} (${refPrice.toPrecision(5)} -> ${live.close.toPrecision(5)}).`
          );
          continue;
        }

        pos.currentPrice = live.close;
        pos.currentRecommendAll = live.recommendAll;
        pos.priceHistory.push({ t: Date.now(), p: live.close });
        if (pos.priceHistory.length > 60) {
          pos.priceHistory = pos.priceHistory.slice(-60);
        }

        if (live.close > pos.highWaterMark) pos.highWaterMark = live.close;
        if (live.close < pos.lowWaterMark) pos.lowWaterMark = live.close;

        const movePct =
          pos.side === 'LONG'
            ? ((live.close - pos.entryPrice) / pos.entryPrice) * 100
            : ((pos.entryPrice - live.close) / pos.entryPrice) * 100;
        const mfePct =
          pos.side === 'LONG'
            ? ((pos.highWaterMark - pos.entryPrice) / pos.entryPrice) * 100
            : ((pos.entryPrice - pos.lowWaterMark) / pos.entryPrice) * 100;
        const maePct =
          pos.side === 'LONG'
            ? ((pos.lowWaterMark - pos.entryPrice) / pos.entryPrice) * 100
            : ((pos.entryPrice - pos.highWaterMark) / pos.entryPrice) * 100;
        pos.mfePct = Math.max(pos.mfePct || 0, round(mfePct, 2));
        pos.maePct = Math.min(pos.maePct || 0, round(maePct, 2));

        const armPct = pos.trailingArmPct ?? state.activeParams.trailingArmPct;
        const offsetPct = pos.trailingOffsetPct ?? state.activeParams.trailingOffsetPct;
        if (movePct >= armPct) {
          const proposed =
            pos.side === 'LONG'
              ? live.close * (1 - offsetPct / 100)
              : live.close * (1 + offsetPct / 100);
          if (!pos.trailingArmed) {
            pos.trailingArmed = true;
            pos.trailingStop = proposed;
            pos.stopLoss = pos.side === 'LONG' ? Math.max(pos.stopLoss, proposed) : Math.min(pos.stopLoss, proposed);
            pushEvent(state, 'TRAIL_ARMED', pos.name, `Trailing Stop armed for ${pos.name} at ${pos.stopLoss.toPrecision(6)} (+${round(movePct, 2)}%).`);
          } else {
            const raised =
              pos.side === 'LONG'
                ? proposed > (pos.trailingStop || pos.stopLoss) * 1.0015
                : proposed < (pos.trailingStop || pos.stopLoss) * 0.9985;
            if (raised) {
              pos.trailingStop = proposed;
              pos.stopLoss = pos.side === 'LONG' ? Math.max(pos.stopLoss, proposed) : Math.min(pos.stopLoss, proposed);
              pushEvent(state, 'TRAIL_RAISED', pos.name, `Trailing Stop for ${pos.name} raised to ${pos.stopLoss.toPrecision(6)}.`);
            }
          }
        }

        const allowDecayExit = state.enableMomentumDecayExit !== false;
        if (pos.side === 'LONG') {
          if (live.close >= pos.takeProfit) toClose.push([pos.id, live.close, 'TAKE_PROFIT']);
          else if (live.close <= pos.stopLoss)
            toClose.push([pos.id, live.close, pos.trailingArmed ? 'TRAILING_STOP' : 'STOP_LOSS']);
          else if (allowDecayExit && live.recommendAll - pos.entryRecommendAll <= -0.55 && movePct < -1.0)
            toClose.push([pos.id, live.close, 'MOMENTUM_DECAY']);
        } else {
          if (live.close >= pos.entryPrice * 1.98) toClose.push([pos.id, live.close, 'LIQUIDATED']);
          else if (live.close <= pos.takeProfit) toClose.push([pos.id, live.close, 'TAKE_PROFIT']);
          else if (live.close >= pos.stopLoss)
            toClose.push([pos.id, live.close, pos.trailingArmed ? 'TRAILING_STOP' : 'STOP_LOSS']);
          else if (allowDecayExit && live.recommendAll - pos.entryRecommendAll >= 0.55 && movePct < -1.0)
            toClose.push([pos.id, live.close, 'MOMENTUM_DECAY']);
        }
      }

      for (const [id, price, reason] of toClose) {
        await closePosition(state, id, price, reason);
      }
    } else if (state.eventLog[0]?.ticker !== 'FEED_GUARD') {
      pushEvent(
        state,
        'SCAN',
        'FEED_GUARD',
        'All live market feeds unavailable — position updates, SL/TP exits, and auto-trading are paused to protect paper equity.'
      );
    }

    const portfolioCtx = {
      equity: state.equity,
      cash: state.cash,
      openCount: state.openPositions.length,
      openTickers: state.openPositions.map((p) => p.ticker),
    };

    const evalOptions = { tradeDirection: state.tradeDirection || 'BOTH' };
    const evals = lastCoins.slice(0, 35).map((coin) => ({
      coin,
      ev: evaluateCoin(
        coin,
        state.activeParams,
        state.strategyWeights,
        portfolioCtx,
        state.activeStrategy,
        evalOptions
      ),
    }));

    evals.sort((a, b) => (b.ev.approved ? 100 : 0) + b.ev.debate.edge - ((a.ev.approved ? 100 : 0) + a.ev.debate.edge));
    state.pipelineSnapshots = evals.slice(0, 12).map((x) => x.ev);

    if (isLiveFeed && evals.length > 0 && (manual || state.tickCount % 2 === 1)) {
      const top = evals[0].ev;
      pushEvent(
        state,
        'DEBATE',
        top.name,
        `Debate ${top.name}: Bull ${top.debate.bullScore} vs Bear ${top.debate.bearScore} → ${top.verdict}`
      );
    }

    if (state.autoTrade && isLiveFeed) {
      const maxPerTick = state.maxEntriesPerTick || 2;
      let openedThisTick = 0;
      for (const item of evals) {
        if (openedThisTick >= maxPerTick) break;
        if (state.openPositions.length >= state.activeParams.maxOpenPositions) break;
        if (state.openPositions.some((p) => p.ticker === item.coin.ticker)) continue;
        if (item.ev.approved) {
          const res = await openPositionFromEval(state, item.coin, item.ev, 'AUTO');
          if (res.ok) {
            openedThisTick += 1;
            portfolioCtx.openCount = state.openPositions.length;
            portfolioCtx.openTickers.push(item.coin.ticker);
            portfolioCtx.cash = state.cash;
          }
        }
      }
    }

    recomputeEquity(state);
    return true;
  } finally {
    tickLocks.delete(lockKey);
  }
}

async function runWalkForwardSimulation(sid, state, rounds = 18) {
  let poolSrc = lastCoinsBySession.get(sid) || [];
  if (poolSrc.length < 10) {
    const scanRes = await scanTradingView({
      exchange: 'BINANCE',
      quote: 'USDT',
      sortBy: 'Value.Traded',
      sortOrder: 'desc',
      page: 1,
      limit: 50,
    });
    poolSrc = scanRes.coins.filter((c) => !isStablecoinPair(c));
    lastCoinsBySession.set(sid, poolSrc);
  }
  const pool = poolSrc.slice(0, 32);
  if (pool.length === 0) return { ok: false, error: 'No crypto data available for simulation.' };

  const simulated = [];
  const baseTime = Date.now() - rounds * 18 * 60000;

  for (let i = 0; i < rounds; i++) {
    const coin = pool[i % pool.length];
    const stratIds = ['nfi_x8', 'trading_agents', 'jesse_trend'];
    const chosenStrat = stratIds[i % stratIds.length];

    const ev = evaluateCoin(
      coin,
      state.activeParams,
      state.strategyWeights,
      { equity: state.equity, cash: state.cash, openCount: 0, openTickers: [] },
      chosenStrat,
      { tradeDirection: state.tradeDirection || 'BOTH' }
    );

    const side = ev.signal === 'SHORT' ? 'SHORT' : 'LONG';
    const notional = round(clampNotional(state.equity * 0.1, 2000, 12000), 2);
    const entry = coin.close;

    const drift1h = (coin.change1h || 0) * 0.45;
    const drift4h = (coin.change4h || 0) * 0.25;
    const rawTrend = side === 'LONG' ? drift1h + drift4h : -(drift1h + drift4h);
    const indicatorQuality = (ev.conviction - 52) * 0.08;
    const adxEdge = coin.adx1h >= 24 ? 0.65 : -0.75;
    const overboughtPenalty = side === 'LONG' && coin.rsi > 72 ? -1.4 : 0;
    const stratBonus =
      chosenStrat === 'nfi_x8' && coin.rsi15m < 56 ? 0.75 :
      chosenStrat === 'trading_agents' && Math.abs(coin.recommendAll) > 0.3 ? 0.6 :
      chosenStrat === 'jesse_trend' && coin.adx1h > 25 ? 0.55 : -0.2;

    const noise = (Math.random() - 0.46) * Math.max(1.2, Math.min(4.2, coin.volatilityD * 0.45));
    let movePct = rawTrend * 0.35 + indicatorQuality + adxEdge + overboughtPenalty + stratBonus + noise;
    movePct = Math.max(-ev.trader.slPct, Math.min(ev.trader.tpPct, movePct));

    const exit = side === 'LONG' ? entry * (1 + movePct / 100) : entry * (1 - movePct / 100);
    const fees = round(notional * FEE_RATE * 2, 2);
    const grossPnl = (movePct / 100) * notional;
    const netPnl = round(grossPnl - fees, 2);
    const pnlPct = round((netPnl / notional) * 100, 2);
    const mfePct = round(Math.max(Math.max(0, movePct) + Math.random() * 1.4, pnlPct), 2);
    const maePct = round(Math.min(Math.min(0, movePct) - Math.random() * 0.9, pnlPct), 2);
    const exitReason =
      movePct >= ev.trader.tpPct * 0.92
        ? 'TAKE_PROFIT'
        : movePct <= -ev.trader.slPct * 0.92
        ? 'STOP_LOSS'
        : mfePct >= state.activeParams.trailingArmPct && pnlPct > 0
        ? 'TRAILING_STOP'
        : 'AGENT_EXIT';

    const openedAt = baseTime + i * 15 * 60000;
    const closedAt = openedAt + Math.round((8 + Math.random() * 34) * 60000);

    const trade = {
      id: uid('sim'),
      ticker: coin.ticker,
      name: coin.name,
      exchange: coin.exchange,
      side,
      strategy: 'adaptive_meta',
      leadStrategy: chosenStrat,
      entryPrice: entry,
      exitPrice: exit,
      notional,
      fees,
      pnl: netPnl,
      pnlPct,
      mfePct,
      maePct,
      entryRsi: coin.rsi,
      entryAdx: coin.adx1h,
      entryRecommendAll: coin.recommendAll,
      entryConviction: ev.conviction,
      exitReason,
      openedAt,
      closedAt,
      simulated: true,
    };

    simulated.push(trade);
    state.closedTrades.unshift(trade);
    state.cash = round(state.cash + netPnl, 2);
    state.realizedPnl = round(state.realizedPnl + netPnl, 2);
    const openLockedValue = state.openPositions.reduce((s, p) => s + p.notional + (p.unrealizedPnl || 0), 0);
    state.equityCurve.push({
      t: closedAt,
      equity: round(state.cash + openLockedValue, 2),
      realized: state.realizedPnl,
    });
  }

  if (state.closedTrades.length > 250) {
    state.closedTrades = state.closedTrades.slice(0, 250);
  }
  if (state.equityCurve.length > 160) {
    state.equityCurve = state.equityCurve.slice(-160);
  }

  recomputeEquity(state);
  pushEvent(
    state,
    'LEARN_APPLIED',
    'SIM-WF',
    `Walk-forward simulation complete: ${rounds} trades evaluated on live TradingView data.`
  );
  const { record } = learnAndApply(state, 'walk_forward');
  pushEvent(
    state,
    'LEARN_APPLIED',
    `GEN-${record.generation}`,
    `Optimized Gen #${record.generation}: ${record.bestStrategyName} leads. ${record.changes[0] || ''}`
  );
  return { ok: true, count: simulated.length, generation: record, state: getPublicState(state) };
}

async function verifyGoogleIdToken(auth, env, credential) {
  if (!credential || typeof credential !== 'string') {
    return { ok: false, error: 'Missing Google ID token credential.' };
  }
  const expectedClientId = getEffectiveClientId(auth, env);
  if (!expectedClientId) {
    return { ok: false, error: 'Google OAuth Client ID is not configured.' };
  }
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const info = await res.json();
    if (!res.ok || !info.sub || !info.email) {
      return { ok: false, error: info.error_description || 'Invalid Google ID token.' };
    }
    if (info.email_verified === 'false' || info.email_verified === false) {
      return { ok: false, error: 'Google account email is not verified.' };
    }
    if (info.aud !== expectedClientId) {
      return { ok: false, error: 'Google token audience does not match configured Client ID.' };
    }
    const user = {
      id: 'google_' + String(info.sub).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 56),
      provider: 'google',
      email: String(info.email).trim().toLowerCase(),
      name: String(info.name || info.email.split('@')[0]).trim(),
      picture: String(info.picture || ''),
      signedInAt: Date.now(),
    };
    auth.activeUser = user;
    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: `Google verification failed: ${err.message}` };
  }
}

async function findCoin(sid, ticker) {
  const map = await fetchSpecificTickers([ticker]);
  const lastCoins = lastCoinsBySession.get(sid) || [];
  let coin = map.get(ticker) || lastCoins.find((c) => c.ticker.toUpperCase() === ticker.toUpperCase());
  if (!coin) {
    const scanRes = await scanTradingView({ search: ticker.split(':')[1] || ticker, limit: 5 });
    coin = scanRes.coins.find((c) => c.ticker.toUpperCase() === ticker.toUpperCase()) || scanRes.coins[0];
  }
  return coin || null;
}

async function loadAuth(store, sid) {
  const key = `sess:${sid}:auth`;
  const existing = await store.get(key);
  if (existing) {
    return normalizeAuth(existing);
  }
  return defaultAuth();
}

function stateKey(sid, auth) {
  if (auth?.activeUser?.provider === 'google' && auth?.activeUser?.id) {
    return `user:${auth.activeUser.id}:state`;
  }
  return `sess:${sid}:state:default`;
}

async function loadState(store, sid, auth) {
  const raw = await store.get(stateKey(sid, auth));
  return normalizeState(raw);
}

async function saveState(store, sid, auth, state, opts = {}) {
  if (!opts.memoryOnly) {
    state._lastKvSaveAt = Date.now();
  }
  return await store.put(stateKey(sid, auth), state, opts);
}

async function saveAuth(store, sid, auth) {
  await store.put(`sess:${sid}:auth`, auth);
}

async function loadWalletSession(store, sid, auth = null) {
  const userId = auth?.activeUser?.id || null;
  if (userId) {
    const userWallet = await store.get(`user:${userId}:wallet`);
    if (userWallet?.address) return userWallet;
    const sessWallet = await store.get(`sess:${sid}:wallet`);
    if (sessWallet?.address) {
      await store.put(`user:${userId}:wallet`, sessWallet);
      return sessWallet;
    }
    return null;
  }
  const raw = await store.get(`sess:${sid}:wallet`);
  return raw?.address ? raw : null;
}

async function saveWalletSession(store, sid, session, auth = null) {
  const userId = auth?.activeUser?.id || null;
  if (!session) {
    await store.delete(`sess:${sid}:wallet`);
    if (userId) {
      await store.delete(`user:${userId}:wallet`);
    }
  } else {
    await store.put(`sess:${sid}:wallet`, session);
    if (userId) {
      await store.put(`user:${userId}:wallet`, session);
    }
  }
}

async function getWalkForwardRunsToday(store, sid) {
  const raw = await store.get(`sess:${sid}:wf_usage:${todayUtcKey()}`);
  return Number(raw?.count || 0);
}

async function incrementWalkForwardRunsToday(store, sid) {
  const key = `sess:${sid}:wf_usage:${todayUtcKey()}`;
  const current = await getWalkForwardRunsToday(store, sid);
  const next = current + 1;
  await store.put(key, { count: next, updatedAt: Date.now() });
  return next;
}

async function resolveWalletState(store, sid, env, forceRefresh = false, auth = null) {
  const effectiveAuth = auth ?? (await loadAuth(store, sid));
  const config = resolveGateConfig(env);
  const existing = await loadWalletSession(store, sid, effectiveAuth);
  const { session, refreshed } = await refreshWalletSessionIfStale(existing, config, forceRefresh);
  if (refreshed) {
    await saveWalletSession(store, sid, session, effectiveAuth);
  }
  const runsToday = await getWalkForwardRunsToday(store, sid);
  return {
    config,
    session,
    wallet: formatPublicWalletState(session, config, runsToday),
  };
}

async function maybeDispatchTradeAlert(store, sid, env, event) {
  try {
    const raw = await store.get(`sess:${sid}:alerts`);
    const cfg = normalizeAlertConfig(raw);
    if (!cfg.enabled) return;
    if (event.kind === 'OPEN' && !cfg.notifyOnOpen) return;
    if (event.kind === 'CLOSE' && !cfg.notifyOnClose) return;
    if (event.kind === 'OPEN' && event.conviction != null && event.conviction < cfg.minConviction) {
      return;
    }
    const { wallet } = await resolveWalletState(store, sid, env, false);
    if (!wallet.entitlements.webhookAlertsEnabled) return;
    const res = await dispatchAlertNotification(cfg, event);
    cfg.lastSentAt = Date.now();
    cfg.lastStatus = res.ok ? res.status : res.error;
    if (res.ok) cfg.sentCount = (cfg.sentCount || 0) + 1;
    await store.put(`sess:${sid}:alerts`, cfg);
  } catch {
    // Non-blocking: never fail trading operations due to webhook delivery errors
  }
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  const url = new URL(request.url);
  const pathname = url.pathname;
  const isHttps = url.protocol === 'https:';
  const store = createStorage(env);
  const { sid, isNew } = resolveSessionId(request);
  const resOpts = { sid, setCookie: isNew, isHttps };

  try {
    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse(
        200,
        { ok: true, runtime: 'cloudflare-pages', d1Bound: store.d1Bound, kvBound: store.kvBound, ts: Date.now() },
        resOpts
      );
    }

    const auth = await loadAuth(store, sid);
    const loadEntitledState = async () => {
      const state = await loadState(store, sid, auth);
      const { wallet } = await resolveWalletState(store, sid, env, false);
      if (enforceStrategyAccess(state, wallet)) {
        await saveState(store, sid, auth, state);
      }
      return { state, wallet };
    };

    if (pathname === '/api/screener' && request.method === 'GET') {
      const { state } = await loadEntitledState();
      const scanRes = await scanTradingView({
        search: url.searchParams.get('search') || '',
        exchange: url.searchParams.get('exchange') || 'ALL',
        quote: url.searchParams.get('quote') || 'ALL',
        rating: url.searchParams.get('rating') || 'ALL',
        sortBy: url.searchParams.get('sortBy') || 'Value.Traded',
        sortOrder: url.searchParams.get('sortOrder') || 'desc',
        page: Number(url.searchParams.get('page') || 1),
        limit: Number(url.searchParams.get('limit') || 50),
        minVolume: Number(url.searchParams.get('minVolume') || 0),
      });

      const portfolioCtx = {
        equity: state.equity,
        cash: state.cash,
        openCount: state.openPositions.length,
        openTickers: state.openPositions.map((p) => p.ticker),
      };

      const enriched = scanRes.coins.map((coin) => ({
        ...coin,
        agent: evaluateCoin(
          coin,
          state.activeParams,
          state.strategyWeights,
          portfolioCtx,
          state.activeStrategy,
          { tradeDirection: state.tradeDirection || 'BOTH' }
        ),
      }));

      return jsonResponse(200, { ...scanRes, coins: enriched }, resOpts);
    }

    const tickMaterialSig = (st) =>
      `${st.openPositions.length}|${st.closedTrades.length}|${st.generations.length}|${st.openPositions.filter((p) => p.trailingArmed).length}|${st.activeStrategy}`;

    if (pathname === '/api/state' && request.method === 'GET') {
      const { state } = await loadEntitledState();
      const interval = state.tickIntervalMs || 8000;
      const shouldAutoTick =
        (state.autoTrade || state.openPositions.length > 0) &&
        (!state.lastTickAt || Date.now() - state.lastTickAt >= interval);

      if (shouldAutoTick) {
        const beforeSig = tickMaterialSig(state);
        const ticked = await runTick(sid, state, auth, false);
        if (ticked) {
          const materialChange = tickMaterialSig(state) !== beforeSig;
          const checkpointDue = Date.now() - (state._lastKvSaveAt || 0) >= KV_CHECKPOINT_INTERVAL_MS;
          await saveState(store, sid, auth, state, { memoryOnly: !materialChange && !checkpointDue });
        }
      }
      return jsonResponse(200, getPublicState(state), resOpts);
    }

    if (pathname === '/api/tick' && request.method === 'POST') {
      const { state } = await loadEntitledState();
      const beforeSig = tickMaterialSig(state);
      const ticked = await runTick(sid, state, auth, true);
      if (ticked) {
        const materialChange = tickMaterialSig(state) !== beforeSig;
        const checkpointDue = Date.now() - (state._lastKvSaveAt || 0) >= KV_CHECKPOINT_INTERVAL_MS;
        await saveState(store, sid, auth, state, { memoryOnly: !materialChange && !checkpointDue });
      }
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/order' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const { state } = await loadEntitledState();
      const ticker = String(body.ticker || '');
      const coin = await findCoin(sid, ticker);
      if (!coin || coin.isOfflineSim) {
        return jsonResponse(
          400,
          {
            ok: false,
            error: coin?.isOfflineSim
              ? 'Live market feed is unavailable; orders are paused until live prices resume.'
              : `Coin ${ticker} not found.`,
            state: getPublicState(state),
          },
          resOpts
        );
      }
      const ev = evaluateCoin(
        coin,
        state.activeParams,
        state.strategyWeights,
        {
          equity: state.equity,
          cash: state.cash,
          openCount: state.openPositions.length,
          openTickers: state.openPositions.map((p) => p.ticker),
        },
        state.activeStrategy,
        { tradeDirection: state.tradeDirection || 'BOTH' }
      );
      const chosenSide = body.side === 'SHORT' ? 'SHORT' : 'LONG';
      ev.trader.side = chosenSide;
      ev.trader.allocationUsd = Number(body.allocationUsd) || Math.min(8000, state.equity * 0.08);
      ev.trader.stopLoss = chosenSide === 'LONG' ? coin.close * (1 - ev.trader.slPct / 100) : coin.close * (1 + ev.trader.slPct / 100);
      ev.trader.takeProfit = chosenSide === 'LONG' ? coin.close * (1 + ev.trader.tpPct / 100) : coin.close * (1 - ev.trader.tpPct / 100);
      ev.verdictReason = `Manual ${chosenSide} order on ${coin.name}.`;
      const result = await openPositionFromEval(state, coin, ev, 'MANUAL');
      await saveState(store, sid, auth, state);
      if (result.ok && result.position) {
        await maybeDispatchTradeAlert(store, sid, env, {
          kind: 'OPEN',
          side: result.position.side,
          ticker: result.position.ticker,
          strategy: state.activeStrategy,
          price: result.position.entryPrice,
          conviction: ev.conviction,
          stopLoss: result.position.stopLoss,
          takeProfit: result.position.takeProfit,
          reason: ev.verdictReason,
        });
      }
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/close' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, auth);
      const result = await closePosition(state, body.positionId, null, 'MANUAL_CLOSE');
      await saveState(store, sid, auth, state);
      if (result.ok && result.trade) {
        await maybeDispatchTradeAlert(store, sid, env, {
          kind: 'CLOSE',
          side: result.trade.side,
          ticker: result.trade.ticker,
          strategy: result.trade.strategy,
          price: result.trade.exitPrice,
          pnl: result.trade.pnl,
          exitReason: result.trade.exitReason,
        });
      }
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/tighten' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, auth);
      const result = tightenTrailingStop(state, body.positionId);
      await saveState(store, sid, auth, state);
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/config' && request.method === 'POST') {
      const body = await readJsonBody(request);
      if (body.activeStrategy || body.autoLearn === true || body.strategyWeights) {
        const { wallet } = await resolveWalletState(store, sid, env, false, auth);
        if (body.activeStrategy) {
          const gate = checkStrategyAccess(body.activeStrategy, wallet);
          if (!gate.ok) {
            return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
          }
        }
        if (body.autoLearn === true) {
          const gate = checkLearnApplyAccess(wallet);
          if (!gate.ok) {
            return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
          }
        }
        if (body.strategyWeights) {
          const gate = checkStrategyAccess('adaptive_meta', wallet);
          if (!gate.ok) {
            return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
          }
        }
      }
      const state = await loadState(store, sid, auth);
      const { changedKeys } = applyConfigPatch(state, body);
      if (changedKeys.length > 0) {
        pushEvent(
          state,
          'CONFIG',
          'SETTINGS',
          `Updated AI settings (${state.activeStrategy}, ${state.tradeDirection}, SL ${state.activeParams.slPct}% / TP ${state.activeParams.tpPct}%, Max ${state.activeParams.maxOpenPositions} pos).`
        );
      }
      await saveState(store, sid, auth, state);
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/reset' && request.method === 'POST') {
      const state = createInitialState();
      await saveState(store, sid, auth, state);
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/learn/apply' && request.method === 'POST') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const gate = checkLearnApplyAccess(wallet);
      if (!gate.ok) {
        return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
      }
      const state = await loadState(store, sid, auth);
      const { record } = learnAndApply(state, 'manual');
      pushEvent(
        state,
        'LEARN_APPLIED',
        `GEN-${record.generation}`,
        `Applied Gen #${record.generation} analysis (${record.bestStrategyName}). ${record.changes[0] || ''}`
      );
      await saveState(store, sid, auth, state);
      return jsonResponse(200, { ok: true, record, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/learn/simulate' && request.method === 'POST') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const gate = checkWalkForwardAccess(wallet);
      if (!gate.ok) {
        return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
      }
      const body = await readJsonBody(request);
      const rounds = Math.max(6, Math.min(36, Number(body.rounds || 18)));
      const state = await loadState(store, sid, auth);
      const result = await runWalkForwardSimulation(sid, state, rounds);
      if (result.ok) {
        await saveState(store, sid, auth, state);
        await incrementWalkForwardRunsToday(store, sid);
      }
      const { wallet: nextWallet } = await resolveWalletState(store, sid, env, false);
      return jsonResponse(result.ok ? 200 : 400, { ...result, wallet: nextWallet }, resOpts);
    }

    // === Wallet Connect & $KANDLE Token Gating ===
    if (pathname === '/api/wallet/status' && request.method === 'GET') {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      const { wallet } = await resolveWalletState(store, sid, env, forceRefresh);
      return jsonResponse(200, wallet, resOpts);
    }

    if (pathname === '/api/wallet/nonce' && request.method === 'POST') {
      const config = resolveGateConfig(env);
      const payload = createNoncePayload(sid, config);
      await store.put(`sess:${sid}:wallet_nonce`, payload);
      return jsonResponse(200, { ok: true, ...payload }, resOpts);
    }

    if (pathname === '/api/wallet/verify' && request.method === 'POST') {
      const config = resolveGateConfig(env);
      const body = await readJsonBody(request);
      const nonceRecord = await store.get(`sess:${sid}:wallet_nonce`);
      await store.delete(`sess:${sid}:wallet_nonce`);

      const originHeader = request.headers.get('Origin') || '';
      let expectedDomain = url.host;
      if (originHeader) {
        try {
          const originHost = new URL(originHeader).host.toLowerCase();
          if (
            originHost === url.host.toLowerCase() ||
            originHost === 'kandlescope.web.app' ||
            originHost === 'kandlescope.firebaseapp.com' ||
            originHost === 'kandlescope.pages.dev' ||
            originHost.endsWith('.kandlescope.pages.dev')
          ) {
            expectedDomain = originHost;
          }
        } catch {
          // keep url.host fallback
        }
      }

      const result = await verifyWalletSignatureAndBalance({
        address: body.address,
        message: body.message,
        signature: body.signature,
        nonceRecord,
        sessionId: sid,
        expectedDomain,
        config,
      });

      if (!result.ok) {
        return jsonResponse(result.status || 400, result, resOpts);
      }

      await saveWalletSession(store, sid, result.session, auth);
      const runsToday = await getWalkForwardRunsToday(store, sid);
      const wallet = formatPublicWalletState(result.session, config, runsToday);
      return jsonResponse(200, { ok: true, wallet }, resOpts);
    }

    if (pathname === '/api/wallet/disconnect' && request.method === 'POST') {
      await saveWalletSession(store, sid, null, auth);
      await store.delete(`sess:${sid}:wallet_nonce`);
      const { wallet } = await resolveWalletState(store, sid, env, false, auth);
      const state = await loadState(store, sid, auth);
      if (enforceStrategyAccess(state, wallet)) {
        await saveState(store, sid, auth, state);
      }
      return jsonResponse(200, { ok: true, wallet, state: getPublicState(state) }, resOpts);
    }

    // === QUANT Signal Alert Webhooks ===
    if (pathname === '/api/alerts/config' && request.method === 'GET') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const raw = (await store.get(`sess:${sid}:alerts`)) || defaultAlertConfig();
      return jsonResponse(200, formatPublicAlertConfig(raw, wallet), resOpts);
    }

    if (pathname === '/api/alerts/config' && request.method === 'POST') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const gate = checkQuantAlertAccess(wallet);
      if (!gate.ok) {
        return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
      }
      const body = await readJsonBody(request);
      const existing = (await store.get(`sess:${sid}:alerts`)) || defaultAlertConfig();
      const updated = applyAlertConfigPatch(existing, body);
      if (!updated.ok) {
        return jsonResponse(400, { ok: false, error: updated.error, wallet }, resOpts);
      }
      await store.put(`sess:${sid}:alerts`, updated.config);
      return jsonResponse(
        200,
        { ok: true, alerts: formatPublicAlertConfig(updated.config, wallet), wallet },
        resOpts
      );
    }

    if (pathname === '/api/alerts/test' && request.method === 'POST') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const gate = checkQuantAlertAccess(wallet);
      if (!gate.ok) {
        return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
      }
      const existing = normalizeAlertConfig((await store.get(`sess:${sid}:alerts`)) || defaultAlertConfig());
      const res = await dispatchAlertNotification(existing, {
        kind: 'TEST',
        side: 'LONG',
        ticker: 'BINANCE:BTCUSDT',
        strategy: 'Adaptive Meta-Agent',
        price: 94250,
        conviction: 84,
        reason: 'Test signal triggered from KandleScope QUANT Alerts panel.',
      });
      existing.lastSentAt = Date.now();
      existing.lastStatus = res.ok ? res.status : res.error;
      if (res.ok) existing.sentCount = (existing.sentCount || 0) + 1;
      await store.put(`sess:${sid}:alerts`, existing);
      return jsonResponse(
        res.ok ? 200 : 400,
        { ...res, alerts: formatPublicAlertConfig(existing, wallet), wallet },
        resOpts
      );
    }

    // === QUANT PulseScope Live Crypto Sentiment ===
    if (pathname === '/api/sentiment' && request.method === 'GET') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const gate = checkPulseSentimentAccess(wallet);
      if (!gate.ok) {
        return jsonResponse(gate.status, { ...gate, wallet }, resOpts);
      }
      const symbol = url.searchParams.get('symbol') || 'BTC';
      const data = await fetchPulseSentiment(symbol);
      return jsonResponse(200, data, resOpts);
    }

    // === Google Sign-In ===
    if (pathname === '/api/auth/me' && request.method === 'GET') {
      return jsonResponse(200, getPublicAuth(auth, env), resOpts);
    }

    if (pathname === '/api/auth/google-config' && request.method === 'POST') {
      if ((env?.GOOGLE_CLIENT_ID || '').trim()) {
        return jsonResponse(
          400,
          { ok: false, error: 'Google Client ID is configured via server environment variable.' },
          resOpts
        );
      }
      const body = await readJsonBody(request);
      auth.googleClientId = String(body.googleClientId || '').trim();
      await saveAuth(store, sid, auth);
      return jsonResponse(200, { ok: true, auth: getPublicAuth(auth, env) }, resOpts);
    }

    if (pathname === '/api/auth/google' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const result = await verifyGoogleIdToken(auth, env, body.credential);
      if (!result.ok) {
        const status = result.error?.includes('not configured') ? 400 : 401;
        return jsonResponse(status, result, resOpts);
      }
      await saveAuth(store, sid, auth);
      const state = await loadState(store, sid, auth);
      pushEvent(state, 'SCAN', 'ACCOUNT', `Switched to isolated portfolio for ${result.user.name}.`);
      await saveState(store, sid, auth, state);
      return jsonResponse(
        200,
        { ok: true, user: result.user, auth: getPublicAuth(auth, env), state: getPublicState(state) },
        resOpts
      );
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      auth.activeUser = null;
      await saveAuth(store, sid, auth);
      const state = await loadState(store, sid, auth);
      pushEvent(state, 'SCAN', 'ACCOUNT', 'Switched back to guest workspace portfolio.');
      await saveState(store, sid, auth, state);
      return jsonResponse(
        200,
        { ok: true, auth: getPublicAuth(auth, env), state: getPublicState(state) },
        resOpts
      );
    }

    // === Global Paper Trading Leaderboard ===
    const readLeaderboard = async () => {
      const raw = await store.get('global:leaderboard');
      if (Array.isArray(raw)) return raw;
      if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        } catch {
          // ignore malformed legacy string
        }
      }
      return [];
    };

    if (pathname === '/api/leaderboard' && request.method === 'GET') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : `s:${sid}`;
      const raw = await readLeaderboard();
      const entries = raw.map((e) => ({ ...e, isSelf: e.id === selfId }));
      return jsonResponse(200, { ok: true, entries, totalCount: entries.length }, resOpts);
    }

    if (pathname === '/api/leaderboard/publish' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const state = await loadState(store, sid, auth);
      const pub = getPublicState(state);
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : `s:${sid}`;

      const cleanAlias = String(body.displayName || '').trim().slice(0, 24).replace(/[<>]/g, '');
      const fallbackName =
        auth?.activeUser?.name?.split(' ')[0] ||
        (wallet.connected && wallet.address ? `${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}` : `Trader-${sid.slice(0, 4).toUpperCase()}`);
      const displayName = cleanAlias || fallbackName;
      const initial = pub.initialBalance || 100000;
      const returnPct = Number((((pub.equity - initial) / initial) * 100).toFixed(2));

      const entry = {
        id: selfId,
        displayName,
        tier: wallet.tier || 'free',
        walletShort: wallet.connected && wallet.address ? `${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}` : null,
        equity: Number(pub.equity.toFixed(2)),
        returnPct,
        winRate: Number((pub.analytics?.overall?.winRate ?? 0).toFixed(1)),
        profitFactor: Number((pub.analytics?.overall?.profitFactor ?? 0).toFixed(2)),
        trades: pub.closedTrades?.length ?? 0,
        activeStrategy: pub.activeStrategy || 'adaptive_meta',
        generation: pub.generations?.[0]?.generation ?? 0,
        updatedAt: Date.now(),
      };

      const raw = await readLeaderboard();
      const list = raw.filter((e) => e.id !== selfId);
      list.push(entry);
      list.sort((a, b) => b.returnPct - a.returnPct || b.trades - a.trades || b.updatedAt - a.updatedAt);
      const trimmed = list.slice(0, 50);
      await store.put('global:leaderboard', trimmed);

      const entries = trimmed.map((e) => ({ ...e, isSelf: e.id === selfId }));
      return jsonResponse(200, { ok: true, entry: { ...entry, isSelf: true }, entries }, resOpts);
    }

    if (pathname === '/api/leaderboard/remove' && request.method === 'POST') {
      const { wallet } = await resolveWalletState(store, sid, env, false);
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : `s:${sid}`;
      const raw = await readLeaderboard();
      const trimmed = raw.filter((e) => e.id !== selfId);
      await store.put('global:leaderboard', trimmed);
      const entries = trimmed.map((e) => ({ ...e, isSelf: e.id === selfId }));
      return jsonResponse(200, { ok: true, entries }, resOpts);
    }

    return jsonResponse(404, { ok: false, error: `Route not found: ${pathname}` }, resOpts);
  } catch (err) {
    console.error('[API Error]', pathname, err);
    return jsonResponse(500, { ok: false, error: err.message || 'Internal Server Error' }, resOpts);
  }
}
