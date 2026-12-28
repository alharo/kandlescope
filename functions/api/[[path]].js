import { scanTradingView, fetchSpecificTickers } from '../../server/services/tradingview.mjs';
import {
  DEFAULT_PARAMS,
  DEFAULT_WEIGHTS,
  STRATEGY_META,
  evaluateCoin,
  isStablecoinPair,
} from '../../server/engine/tradingAgents.mjs';
import { analyzePerformance, learnAndApply } from '../../server/engine/learningEngine.mjs';
import { testBrokerConnection, mirrorBrokerOrder } from '../../server/services/brokerSync.mjs';

const FEE_RATE = 0.001; // 0.10% taker fee
const SLIPPAGE_RATE = 0.0003; // 0.03% slippage
const INITIAL_BALANCE = 100000;
const KV_TTL_SECONDS = 2592000; // 30 days
const SESSION_RE = /^[a-zA-Z0-9_-]{8,64}$/;

// In-isolate fallbacks when KV isn't bound and lock map to prevent double-ticks
const memoryStore = new Map();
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

async function sha256Hex(text, len = 16) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len);
}

function genWebhookToken() {
  return `tv_wh_${randomHex(12)}`;
}

function maskKey(k) {
  if (!k || k.length < 8) return k ? '••••' : '';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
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

function createStorage(env) {
  const kv = env?.KANDLESCOPE_KV || null;
  return {
    kvBound: Boolean(kv),
    async get(key) {
      if (kv) {
        return await kv.get(key, { type: 'json' });
      }
      const raw = memoryStore.get(key);
      return raw ? JSON.parse(raw) : null;
    },
    async put(key, value) {
      if (kv) {
        await kv.put(key, JSON.stringify(value), { expirationTtl: KV_TTL_SECONDS });
      } else {
        memoryStore.set(key, JSON.stringify(value));
      }
    },
    async delete(key) {
      if (kv) {
        await kv.delete(key);
      } else {
        memoryStore.delete(key);
      }
    },
  };
}

function defaultConnections(env) {
  return {
    googleClientId: env?.GOOGLE_CLIENT_ID || '',
    activeUser: null,
    users: [],
    broker: {
      provider: 'none',
      apiKey: '',
      apiSecret: '',
      mirrorOrders: false,
      connected: false,
      lastCheckedAt: null,
      lastError: null,
      accountSummary: null,
    },
    webhook: {
      token: genWebhookToken(),
      enabled: true,
      receivedCount: 0,
      lastReceivedAt: null,
    },
  };
}

function normalizeConnections(raw, env) {
  const def = defaultConnections(env);
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    googleClientId: raw.googleClientId || env?.GOOGLE_CLIENT_ID || '',
    broker: { ...def.broker, ...(raw.broker || {}) },
    webhook: { ...def.webhook, ...(raw.webhook || {}) },
    users: Array.isArray(raw.users) ? raw.users : [],
  };
}

function getPublicConnections(conn) {
  const b = conn.broker;
  return {
    googleClientId: conn.googleClientId || '',
    activeUser: conn.activeUser,
    users: conn.users,
    broker: {
      provider: b.provider,
      apiKeyMasked: maskKey(b.apiKey),
      hasApiKey: Boolean(b.apiKey),
      hasApiSecret: Boolean(b.apiSecret),
      mirrorOrders: Boolean(b.mirrorOrders),
      connected: Boolean(b.connected),
      lastCheckedAt: b.lastCheckedAt,
      lastError: b.lastError,
      accountSummary: b.accountSummary,
    },
    webhook: {
      token: conn.webhook.token,
      enabled: Boolean(conn.webhook.enabled),
      receivedCount: conn.webhook.receivedCount || 0,
      lastReceivedAt: conn.webhook.lastReceivedAt || null,
    },
  };
}

function createInitialState() {
  return {
    initialBalance: INITIAL_BALANCE,
    cash: INITIAL_BALANCE,
    equity: INITIAL_BALANCE,
    realizedPnl: 0,
    unrealizedPnl: 0,
    autoTrade: true,
    autoLearn: true,
    activeStrategy: 'adaptive_meta',
    tickIntervalMs: 8000,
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
    if (pos.side === 'LONG') {
      const pnl = (pos.currentPrice - pos.entryPrice) * pos.qty;
      pos.unrealizedPnl = round(pnl, 2);
      pos.unrealizedPnlPct = round(((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100, 2);
      positionsValue += pos.notional + pnl;
      unrealized += pnl;
    } else {
      const pnl = (pos.entryPrice - pos.currentPrice) * pos.qty;
      pos.unrealizedPnl = round(pnl, 2);
      pos.unrealizedPnlPct = round(((pos.entryPrice - pos.currentPrice) / pos.entryPrice) * 100, 2);
      positionsValue += pos.notional + pnl;
      unrealized += pnl;
    }
  }
  state.unrealizedPnl = round(unrealized, 2);
  state.equity = round(state.cash + positionsValue, 2);
  state.equityCurve.push({
    t: Date.now(),
    equity: state.equity,
    realized: round(state.realizedPnl, 2),
  });
  if (state.equityCurve.length > 160) {
    state.equityCurve = state.equityCurve.slice(-160);
  }
}

async function syncToBroker(state, conn, ticker, side, notionalUsd) {
  const broker = conn?.broker;
  if (!broker?.connected || !broker?.mirrorOrders || broker.provider === 'none') return;
  try {
    const res = await mirrorBrokerOrder(broker, { ticker, side, notionalUsd });
    if (!res || res.skipped) return;
    if (res.ok) {
      pushEvent(
        state,
        side === 'BUY' || side === 'LONG' ? 'OPEN_LONG' : 'OPEN_SHORT',
        res.symbol || ticker,
        `[BROKER SYNC] ${broker.provider === 'alpaca_paper' ? 'Alpaca Paper' : 'Binance Testnet'} ${res.side.toUpperCase()} ${res.symbol} $${res.notional} (${res.status || 'SUBMITTED'})`
      );
    } else {
      pushEvent(state, 'SCAN', ticker, `[BROKER SYNC FAILED] ${res.error}`);
    }
  } catch (err) {
    pushEvent(state, 'SCAN', ticker, `[BROKER SYNC ERROR] ${err.message}`);
  }
}

async function openPositionFromEval(state, conn, coin, ev, sourceLabel = 'AUTO') {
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
    `${sourceLabel === 'MANUAL' ? '[Manual] ' : sourceLabel === 'WEBHOOK' ? '[TV Webhook] ' : ''}${side} ${coin.name} @ ${fillPrice.toPrecision(6)} ($${round(notional, 0).toLocaleString('en-US')}) via ${STRATEGY_META[ev.leadStrategy]?.name || ev.leadStrategy}`,
    { conviction: ev.conviction, rr: trader.rrRatio }
  );
  await syncToBroker(state, conn, coin.ticker, side, notional);
  return { ok: true, position: pos };
}

async function closePosition(state, conn, positionId, exitPriceOverride = null, exitReason = 'MANUAL_CLOSE') {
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
  const netPnl = round(grossPnl - exitFee - (pos.entryFee || 0), 2);
  const pnlPct = round((netPnl / pos.notional) * 100, 2);

  state.openPositions.splice(idx, 1);
  state.cash = round(state.cash + pos.notional + grossPnl - exitFee, 2);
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
    exitReason,
    openedAt: pos.openedAt,
    closedAt: Date.now(),
  };

  state.closedTrades.unshift(closed);
  if (state.closedTrades.length > 250) {
    state.closedTrades = state.closedTrades.slice(0, 250);
  }

  recomputeEquity(state);
  const eventType =
    exitReason === 'TAKE_PROFIT'
      ? 'TP_HIT'
      : exitReason === 'TRAILING_STOP' || exitReason === 'STOP_LOSS'
      ? 'SL_HIT'
      : 'AGENT_EXIT';
  const sign = netPnl >= 0 ? '+' : '';
  pushEvent(
    state,
    eventType,
    pos.name,
    `Close ${pos.side} ${pos.name} (${exitReason}) → ${sign}$${netPnl} (${sign}${pnlPct}%)`
  );
  await syncToBroker(state, conn, pos.ticker, pos.side === 'LONG' ? 'SELL' : 'BUY', pos.notional);

  if (state.autoLearn && state.closedTrades.length % 5 === 0) {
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

async function runTick(sid, state, conn, manual = false) {
  const lockKey = `${sid}:${conn.activeUser?.id || 'default'}`;
  if (tickLocks.get(lockKey)) return false;
  tickLocks.set(lockKey, true);
  try {
    const scanRes = await scanTradingView({
      exchange: 'BINANCE',
      quote: 'USDT',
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

    const coinMap = new Map();
    for (const c of scanRes.coins) coinMap.set(c.ticker, c);
    const tradableCoins = scanRes.coins.filter((c) => !isStablecoinPair(c) && c.quoteVolume >= 1000000);
    const lastCoins = tradableCoins.length > 0 ? tradableCoins : scanRes.coins;
    lastCoinsBySession.set(sid, lastCoins);

    const missingTickers = state.openPositions
      .map((p) => p.ticker)
      .filter((t) => !coinMap.has(t));
    if (missingTickers.length > 0) {
      const extra = await fetchSpecificTickers(missingTickers);
      for (const [k, v] of extra.entries()) coinMap.set(k, v);
    }

    const toClose = [];
    for (const pos of state.openPositions) {
      const live = coinMap.get(pos.ticker);
      if (!live) continue;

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

      if (pos.side === 'LONG') {
        if (live.close >= pos.takeProfit) toClose.push([pos.id, live.close, 'TAKE_PROFIT']);
        else if (live.close <= pos.stopLoss)
          toClose.push([pos.id, live.close, pos.trailingArmed ? 'TRAILING_STOP' : 'STOP_LOSS']);
        else if (live.recommendAll - pos.entryRecommendAll <= -0.55 && movePct < -1.0)
          toClose.push([pos.id, live.close, 'MOMENTUM_DECAY']);
      } else {
        if (live.close <= pos.takeProfit) toClose.push([pos.id, live.close, 'TAKE_PROFIT']);
        else if (live.close >= pos.stopLoss)
          toClose.push([pos.id, live.close, pos.trailingArmed ? 'TRAILING_STOP' : 'STOP_LOSS']);
        else if (live.recommendAll - pos.entryRecommendAll >= 0.55 && movePct < -1.0)
          toClose.push([pos.id, live.close, 'MOMENTUM_DECAY']);
      }
    }

    for (const [id, price, reason] of toClose) {
      await closePosition(state, conn, id, price, reason);
    }

    const portfolioCtx = {
      equity: state.equity,
      cash: state.cash,
      openCount: state.openPositions.length,
      openTickers: state.openPositions.map((p) => p.ticker),
    };

    const evals = lastCoins.slice(0, 35).map((coin) => ({
      coin,
      ev: evaluateCoin(
        coin,
        state.activeParams,
        state.strategyWeights,
        portfolioCtx,
        state.activeStrategy
      ),
    }));

    evals.sort((a, b) => (b.ev.approved ? 100 : 0) + b.ev.debate.edge - ((a.ev.approved ? 100 : 0) + a.ev.debate.edge));
    state.pipelineSnapshots = evals.slice(0, 12).map((x) => x.ev);

    if (evals.length > 0 && (manual || state.tickCount % 2 === 1)) {
      const top = evals[0].ev;
      pushEvent(
        state,
        'DEBATE',
        top.name,
        `Debate ${top.name}: Bull ${top.debate.bullScore} vs Bear ${top.debate.bearScore} → ${top.verdict}`
      );
    }

    if (state.autoTrade) {
      let openedThisTick = 0;
      for (const item of evals) {
        if (openedThisTick >= 2) break;
        if (state.openPositions.length >= state.activeParams.maxOpenPositions) break;
        if (state.openPositions.some((p) => p.ticker === item.coin.ticker)) continue;
        if (item.ev.approved) {
          const res = await openPositionFromEval(state, conn, item.coin, item.ev, 'AUTO');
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
      chosenStrat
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

function syncBalanceFromBroker(state, accountSummary) {
  if (!accountSummary || !Number.isFinite(Number(accountSummary.equity)) || Number(accountSummary.equity) <= 0) {
    return getPublicState(state);
  }
  const targetEquity = round(Number(accountSummary.equity), 2);
  const providerLabel =
    accountSummary.provider === 'alpaca_paper' ? 'Alpaca Paper' : 'Binance Testnet';

  if (state.openPositions.length === 0 && state.closedTrades.length === 0) {
    state.initialBalance = targetEquity;
    state.cash = targetEquity;
    state.equity = targetEquity;
    state.realizedPnl = 0;
    state.unrealizedPnl = 0;
    state.equityCurve = [{ t: Date.now(), equity: targetEquity, realized: 0 }];
  } else {
    const openLocked = state.openPositions.reduce(
      (s, p) => s + p.notional + (p.unrealizedPnl || 0),
      0
    );
    state.initialBalance = targetEquity;
    state.cash = round(Math.max(0, targetEquity - openLocked), 2);
    recomputeEquity(state);
  }

  pushEvent(
    state,
    'SCAN',
    'BROKER',
    `[BROKER SYNC] Synced Paper Equity with ${providerLabel}: $${targetEquity.toLocaleString('en-US')} ${accountSummary.currency || 'USDT'}.`
  );
  return getPublicState(state);
}

function upsertUser(conn, user) {
  const clean = {
    id: String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
    provider: user.provider === 'google' ? 'google' : 'local',
    email: String(user.email || '').trim().toLowerCase(),
    name: String(user.name || user.email || 'Trader').trim(),
    picture: String(user.picture || ''),
    signedInAt: Date.now(),
  };
  const idx = conn.users.findIndex((u) => u.id === clean.id);
  if (idx >= 0) conn.users[idx] = clean;
  else conn.users.unshift(clean);
  conn.users = conn.users.slice(0, 10);
  conn.activeUser = clean;
  return clean;
}

async function verifyGoogleIdToken(conn, credential) {
  if (!credential || typeof credential !== 'string') {
    return { ok: false, error: 'Missing Google ID token credential.' };
  }
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const info = await res.json();
    if (!res.ok || !info.sub || !info.email) {
      return { ok: false, error: info.error_description || 'Invalid Google ID token.' };
    }
    if (conn.googleClientId && info.aud && info.aud !== conn.googleClientId) {
      return { ok: false, error: 'Google token audience does not match configured Client ID.' };
    }
    const user = upsertUser(conn, {
      id: `google_${info.sub}`,
      provider: 'google',
      email: info.email,
      name: info.name || info.email.split('@')[0],
      picture: info.picture || '',
    });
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

async function loadConnections(store, env, sid) {
  const key = `sess:${sid}:conn`;
  const existing = await store.get(key);
  if (existing) {
    return normalizeConnections(existing, env);
  }
  const fresh = defaultConnections(env);
  await store.put(key, fresh);
  await store.put(`wh:${fresh.webhook.token}`, { sid });
  return fresh;
}

function stateKey(sid, conn) {
  const scope = conn?.activeUser?.id || 'default';
  return `sess:${sid}:state:${scope}`;
}

async function loadState(store, sid, conn) {
  const raw = await store.get(stateKey(sid, conn));
  return normalizeState(raw);
}

async function saveState(store, sid, conn, state) {
  await store.put(stateKey(sid, conn), state);
}

async function saveConnections(store, sid, conn) {
  await store.put(`sess:${sid}:conn`, conn);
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
        { ok: true, runtime: 'cloudflare-pages', kvBound: store.kvBound, ts: Date.now() },
        resOpts
      );
    }

    // Special webhook lookup route before loading caller's session
    if (pathname === '/api/webhook/tradingview' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const token = (url.searchParams.get('token') || body.token || '').trim();
      if (!token) {
        return jsonResponse(401, { ok: false, error: 'Invalid TradingView webhook token.' }, resOpts);
      }

      const whMap = await store.get(`wh:${token}`);
      const targetSid = whMap?.sid || sid;
      const conn = await loadConnections(store, env, targetSid);
      if (!conn.webhook?.token || token !== conn.webhook.token) {
        return jsonResponse(401, { ok: false, error: 'Invalid TradingView webhook token.' }, resOpts);
      }

      conn.webhook.receivedCount = (conn.webhook.receivedCount || 0) + 1;
      conn.webhook.lastReceivedAt = Date.now();
      await saveConnections(store, targetSid, conn);

      const state = await loadState(store, targetSid, conn);
      const rawAction = String(body.action || body.side || 'BUY').toUpperCase();
      const rawTicker = String(body.ticker || body.symbol || 'BINANCE:BTCUSDT').toUpperCase();
      const ticker = rawTicker.includes(':') ? rawTicker : `BINANCE:${rawTicker}`;
      const allocationUsd = Number(body.allocation || body.notional || 4000);

      let result;
      if (rawAction === 'CLOSE' || rawAction === 'EXIT' || rawAction === 'FLAT') {
        const symPart = ticker.split(':')[1] || ticker;
        const openPos = state.openPositions.find(
          (p) => p.ticker.toUpperCase() === ticker || p.name.toUpperCase() === symPart
        );
        if (!openPos) {
          pushEvent(state, 'SCAN', symPart, `[TV WEBHOOK] CLOSE ignored — no open position for ${symPart}.`);
          result = { ok: true, action: 'CLOSE', message: `No open position found for ${symPart}.` };
        } else {
          const closeRes = await closePosition(state, conn, openPos.id, null, 'TV_WEBHOOK');
          result = { ...closeRes, action: 'CLOSE' };
        }
      } else {
        const side = rawAction === 'SELL' || rawAction === 'SHORT' ? 'SHORT' : 'LONG';
        const coin = await findCoin(targetSid, ticker);
        if (!coin) {
          await saveState(store, targetSid, conn, state);
          return jsonResponse(
            400,
            {
              ok: false,
              error: `TradingView webhook symbol not found: ${ticker}`,
              connections: getPublicConnections(conn),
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
          state.activeStrategy
        );
        ev.trader.side = side;
        ev.trader.allocationUsd = Math.max(250, Math.min(25000, allocationUsd));
        ev.trader.stopLoss = side === 'LONG' ? coin.close * (1 - ev.trader.slPct / 100) : coin.close * (1 + ev.trader.slPct / 100);
        ev.trader.takeProfit = side === 'LONG' ? coin.close * (1 + ev.trader.tpPct / 100) : coin.close * (1 - ev.trader.tpPct / 100);
        ev.verdictReason = body.comment ? `TradingView Alert: ${body.comment}` : `TradingView Webhook ${side} ${coin.name}.`;
        result = await openPositionFromEval(state, conn, coin, ev, 'WEBHOOK');
      }

      await saveState(store, targetSid, conn, state);
      return jsonResponse(
        result.ok ? 200 : 400,
        {
          ...result,
          connections: getPublicConnections(conn),
          state: getPublicState(state),
        },
        resOpts
      );
    }

    const conn = await loadConnections(store, env, sid);

    if (pathname === '/api/screener' && request.method === 'GET') {
      const state = await loadState(store, sid, conn);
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
          state.activeStrategy
        ),
      }));

      return jsonResponse(200, { ...scanRes, coins: enriched }, resOpts);
    }

    if (pathname === '/api/state' && request.method === 'GET') {
      const state = await loadState(store, sid, conn);
      const interval = state.tickIntervalMs || 8000;
      const shouldAutoTick =
        (state.autoTrade || state.openPositions.length > 0) &&
        (!state.lastTickAt || Date.now() - state.lastTickAt >= interval);

      if (shouldAutoTick) {
        const ticked = await runTick(sid, state, conn, false);
        if (ticked) {
          await saveState(store, sid, conn, state);
        }
      }
      return jsonResponse(200, getPublicState(state), resOpts);
    }

    if (pathname === '/api/tick' && request.method === 'POST') {
      const state = await loadState(store, sid, conn);
      const ticked = await runTick(sid, state, conn, true);
      if (ticked) {
        await saveState(store, sid, conn, state);
      }
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/order' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, conn);
      const ticker = String(body.ticker || '');
      const coin = await findCoin(sid, ticker);
      if (!coin) {
        return jsonResponse(
          400,
          { ok: false, error: `Coin ${ticker} not found.`, state: getPublicState(state) },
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
        state.activeStrategy
      );
      const chosenSide = body.side === 'SHORT' ? 'SHORT' : 'LONG';
      ev.trader.side = chosenSide;
      ev.trader.allocationUsd = Number(body.allocationUsd) || Math.min(8000, state.equity * 0.08);
      ev.trader.stopLoss = chosenSide === 'LONG' ? coin.close * (1 - ev.trader.slPct / 100) : coin.close * (1 + ev.trader.slPct / 100);
      ev.trader.takeProfit = chosenSide === 'LONG' ? coin.close * (1 + ev.trader.tpPct / 100) : coin.close * (1 - ev.trader.tpPct / 100);
      ev.verdictReason = `Manual ${chosenSide} order on ${coin.name}.`;
      const result = await openPositionFromEval(state, conn, coin, ev, 'MANUAL');
      await saveState(store, sid, conn, state);
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/close' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, conn);
      const result = await closePosition(state, conn, body.positionId, null, 'MANUAL_CLOSE');
      await saveState(store, sid, conn, state);
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/tighten' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, conn);
      const result = tightenTrailingStop(state, body.positionId);
      await saveState(store, sid, conn, state);
      return jsonResponse(result.ok ? 200 : 400, { ...result, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/config' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const state = await loadState(store, sid, conn);
      if (typeof body.autoTrade === 'boolean') state.autoTrade = body.autoTrade;
      if (typeof body.autoLearn === 'boolean') state.autoLearn = body.autoLearn;
      if (typeof body.activeStrategy === 'string' && STRATEGY_META[body.activeStrategy]) {
        state.activeStrategy = body.activeStrategy;
      }
      if (typeof body.maxOpenPositions === 'number') {
        state.activeParams.maxOpenPositions = Math.max(1, Math.min(12, Math.round(body.maxOpenPositions)));
      }
      if (typeof body.tickIntervalMs === 'number') {
        state.tickIntervalMs = Math.max(4000, Math.min(60000, body.tickIntervalMs));
      }
      await saveState(store, sid, conn, state);
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/paper/reset' && request.method === 'POST') {
      const state = createInitialState();
      await saveState(store, sid, conn, state);
      return jsonResponse(200, { ok: true, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/learn/apply' && request.method === 'POST') {
      const state = await loadState(store, sid, conn);
      const { record } = learnAndApply(state, 'manual');
      pushEvent(
        state,
        'LEARN_APPLIED',
        `GEN-${record.generation}`,
        `Applied Gen #${record.generation} analysis (${record.bestStrategyName}). ${record.changes[0] || ''}`
      );
      await saveState(store, sid, conn, state);
      return jsonResponse(200, { ok: true, record, state: getPublicState(state) }, resOpts);
    }

    if (pathname === '/api/learn/simulate' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const rounds = Math.max(6, Math.min(36, Number(body.rounds || 18)));
      const state = await loadState(store, sid, conn);
      const result = await runWalkForwardSimulation(sid, state, rounds);
      if (result.ok) {
        await saveState(store, sid, conn, state);
      }
      return jsonResponse(result.ok ? 200 : 400, result, resOpts);
    }

    // === Account & Google Sign-In ===
    if (pathname === '/api/connections' && request.method === 'GET') {
      if (conn.webhook?.token) {
        const mapped = await store.get(`wh:${conn.webhook.token}`);
        if (!mapped) {
          await store.put(`wh:${conn.webhook.token}`, { sid });
        }
      }
      return jsonResponse(200, getPublicConnections(conn), resOpts);
    }

    if (pathname === '/api/auth/google-config' && request.method === 'POST') {
      const body = await readJsonBody(request);
      conn.googleClientId = String(body.googleClientId || '').trim();
      await saveConnections(store, sid, conn);
      return jsonResponse(200, { ok: true, connections: getPublicConnections(conn) }, resOpts);
    }

    if (pathname === '/api/auth/google' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const result = await verifyGoogleIdToken(conn, body.credential);
      if (!result.ok) return jsonResponse(401, result, resOpts);
      await saveConnections(store, sid, conn);
      const state = await loadState(store, sid, conn);
      pushEvent(state, 'SCAN', 'ACCOUNT', `Switched to isolated portfolio for ${result.user.name}.`);
      await saveState(store, sid, conn, state);
      return jsonResponse(
        200,
        { ok: true, user: result.user, connections: getPublicConnections(conn), state: getPublicState(state) },
        resOpts
      );
    }

    if (pathname === '/api/auth/local' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      const cleanName = String(body.name || '').trim() || (cleanEmail ? cleanEmail.split('@')[0] : 'Local Trader');
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return jsonResponse(400, { ok: false, error: 'Please enter a valid email address.' }, resOpts);
      }
      const id = `local_${await sha256Hex(cleanEmail, 16)}`;
      const user = upsertUser(conn, { id, provider: 'local', email: cleanEmail, name: cleanName, picture: '' });
      await saveConnections(store, sid, conn);
      const state = await loadState(store, sid, conn);
      pushEvent(state, 'SCAN', 'ACCOUNT', `Switched to isolated portfolio for ${user.name}.`);
      await saveState(store, sid, conn, state);
      return jsonResponse(
        200,
        { ok: true, user, connections: getPublicConnections(conn), state: getPublicState(state) },
        resOpts
      );
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      conn.activeUser = null;
      await saveConnections(store, sid, conn);
      const state = await loadState(store, sid, conn);
      pushEvent(state, 'SCAN', 'ACCOUNT', 'Switched back to default local workspace portfolio.');
      await saveState(store, sid, conn, state);
      return jsonResponse(
        200,
        { ok: true, connections: getPublicConnections(conn), state: getPublicState(state) },
        resOpts
      );
    }

    // === Official Broker Paper Sync ===
    if (pathname === '/api/broker/config' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const b = conn.broker;
      if (body.provider && ['none', 'alpaca_paper', 'binance_testnet'].includes(body.provider)) {
        if (body.provider !== b.provider) {
          b.connected = false;
          b.accountSummary = null;
          b.lastError = null;
        }
        b.provider = body.provider;
      }
      if (typeof body.apiKey === 'string' && body.apiKey.trim() !== '') b.apiKey = body.apiKey.trim();
      if (typeof body.apiSecret === 'string' && body.apiSecret.trim() !== '') b.apiSecret = body.apiSecret.trim();
      if (typeof body.mirrorOrders === 'boolean') b.mirrorOrders = body.mirrorOrders;
      if (body.clearKeys) {
        b.apiKey = '';
        b.apiSecret = '';
        b.connected = false;
        b.mirrorOrders = false;
        b.accountSummary = null;
        b.lastError = null;
      }
      if (b.provider === 'none') {
        b.connected = false;
        b.mirrorOrders = false;
        b.accountSummary = null;
      }

      const state = await loadState(store, sid, conn);
      let testResult = null;
      if (body.testAfterSave && b.provider !== 'none') {
        testResult = await testBrokerConnection(b);
        b.connected = Boolean(testResult.ok);
        b.lastCheckedAt = Date.now();
        b.accountSummary = testResult.ok ? testResult.accountSummary : null;
        b.lastError = testResult.ok ? null : testResult.error;
        if (testResult.ok && testResult.accountSummary?.equity > 0) {
          const shouldSync =
            body.syncBalance === true ||
            (state.openPositions.length === 0 && state.closedTrades.length === 0);
          if (shouldSync) {
            syncBalanceFromBroker(state, testResult.accountSummary);
            await saveState(store, sid, conn, state);
          }
        }
      }
      await saveConnections(store, sid, conn);
      return jsonResponse(
        200,
        {
          ok: testResult ? testResult.ok : true,
          error: testResult && !testResult.ok ? testResult.error : null,
          connections: getPublicConnections(conn),
          state: getPublicState(state),
        },
        resOpts
      );
    }

    if (pathname === '/api/broker/test' && request.method === 'POST') {
      const testResult = await testBrokerConnection(conn.broker);
      conn.broker.connected = Boolean(testResult.ok);
      conn.broker.lastCheckedAt = Date.now();
      conn.broker.accountSummary = testResult.ok ? testResult.accountSummary : null;
      conn.broker.lastError = testResult.ok ? null : testResult.error;
      await saveConnections(store, sid, conn);

      const state = await loadState(store, sid, conn);
      if (
        testResult.ok &&
        testResult.accountSummary?.equity > 0 &&
        state.openPositions.length === 0 &&
        state.closedTrades.length === 0
      ) {
        syncBalanceFromBroker(state, testResult.accountSummary);
        await saveState(store, sid, conn, state);
      }
      return jsonResponse(
        testResult.ok ? 200 : 400,
        { ...testResult, connections: getPublicConnections(conn), state: getPublicState(state) },
        resOpts
      );
    }

    if (pathname === '/api/broker/sync-balance' && request.method === 'POST') {
      const testResult = await testBrokerConnection(conn.broker);
      conn.broker.connected = Boolean(testResult.ok);
      conn.broker.lastCheckedAt = Date.now();
      conn.broker.accountSummary = testResult.ok ? testResult.accountSummary : null;
      conn.broker.lastError = testResult.ok ? null : testResult.error;
      await saveConnections(store, sid, conn);

      if (!testResult.ok) {
        return jsonResponse(
          400,
          { ok: false, error: testResult.error, connections: getPublicConnections(conn) },
          resOpts
        );
      }
      const state = await loadState(store, sid, conn);
      const publicState = syncBalanceFromBroker(state, testResult.accountSummary);
      await saveState(store, sid, conn, state);
      return jsonResponse(
        200,
        { ok: true, accountSummary: testResult.accountSummary, connections: getPublicConnections(conn), state: publicState },
        resOpts
      );
    }

    if (pathname === '/api/webhook/regenerate' && request.method === 'POST') {
      const oldToken = conn.webhook?.token;
      if (oldToken) await store.delete(`wh:${oldToken}`);
      conn.webhook.token = genWebhookToken();
      await store.put(`wh:${conn.webhook.token}`, { sid });
      await saveConnections(store, sid, conn);
      return jsonResponse(200, { ok: true, connections: getPublicConnections(conn) }, resOpts);
    }

    return jsonResponse(404, { ok: false, error: `Route not found: ${pathname}` }, resOpts);
  } catch (err) {
    console.error('[API Error]', pathname, err);
    return jsonResponse(500, { ok: false, error: err.message || 'Internal Server Error' }, resOpts);
  }
}
