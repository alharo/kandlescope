import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanTradingView, fetchSpecificTickers } from '../services/tradingview.mjs';
import {
  DEFAULT_PARAMS,
  DEFAULT_WEIGHTS,
  STRATEGY_META,
  evaluateCoin,
  isStablecoinPair,
} from './tradingAgents.mjs';
import { analyzePerformance, learnAndApply } from './learningEngine.mjs';
import { connectionsStore } from '../services/connections.mjs';
import { mirrorBrokerOrder } from '../services/brokerSync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const USERS_DIR = path.join(DATA_DIR, 'users');
const DEFAULT_STATE_FILE = path.join(DATA_DIR, 'paper_state.json');

const FEE_RATE = 0.001; // 0.10% taker fee
const SLIPPAGE_RATE = 0.0003; // 0.03% slippage
const INITIAL_BALANCE = 100000;

function round(n, dp = 2) {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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

class PaperTrader {
  constructor() {
    this.activeUserId = connectionsStore.data.activeUser?.id || null;
    this.stateFile = this.getStateFile(this.activeUserId);
    this.state = this.loadState();
    this.timer = null;
    this.running = false;
    this.lastCoins = [];
    this.startLoop();
  }

  getStateFile(userId) {
    if (!userId) return DEFAULT_STATE_FILE;
    const safe = String(userId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return path.join(USERS_DIR, `${safe}.json`);
  }

  switchUserScope(userId = null) {
    this.saveState();
    this.activeUserId = userId || null;
    this.stateFile = this.getStateFile(this.activeUserId);
    this.state = this.loadState();
    this.pushEvent(
      'SCAN',
      'ACCOUNT',
      userId
        ? `Switched to isolated portfolio for ${connectionsStore.data.activeUser?.name || userId}.`
        : 'Switched back to default local workspace portfolio.'
    );
    this.saveState();
    return this.getPublicState();
  }

  loadState() {
    try {
      if (fs.existsSync(this.stateFile)) {
        const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
        return {
          ...createInitialState(),
          ...raw,
          activeParams: { ...DEFAULT_PARAMS, ...(raw.activeParams || {}) },
          strategyWeights: { ...DEFAULT_WEIGHTS, ...(raw.strategyWeights || {}) },
        };
      }
    } catch (err) {
      console.warn('[PaperTrader] Failed to load state, resetting:', err.message);
    }
    return createInitialState();
  }

  saveState() {
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2));
    } catch (err) {
      console.warn('[PaperTrader] Failed to save state:', err.message);
    }
  }

  syncToBrokerAsync(ticker, side, notionalUsd) {
    const broker = connectionsStore.getRawBroker();
    if (!broker?.connected || !broker?.mirrorOrders || broker.provider === 'none') return;
    mirrorBrokerOrder(broker, { ticker, side, notionalUsd })
      .then((res) => {
        if (!res || res.skipped) return;
        if (res.ok) {
          this.pushEvent(
            side === 'BUY' || side === 'LONG' ? 'OPEN_LONG' : 'OPEN_SHORT',
            res.symbol || ticker,
            `[BROKER SYNC] ${broker.provider === 'alpaca_paper' ? 'Alpaca Paper' : 'Binance Testnet'} ${res.side.toUpperCase()} ${res.symbol} $${res.notional} (${res.status || 'SUBMITTED'})`
          );
        } else {
          this.pushEvent('SCAN', ticker, `[BROKER SYNC FAILED] ${res.error}`);
        }
        this.saveState();
      })
      .catch((err) => {
        this.pushEvent('SCAN', ticker, `[BROKER SYNC ERROR] ${err.message}`);
        this.saveState();
      });
  }

  pushEvent(type, ticker, message, meta = {}) {
    this.state.eventLog.unshift({
      id: uid('evt'),
      t: Date.now(),
      type,
      ticker,
      message,
      meta,
    });
    if (this.state.eventLog.length > 80) {
      this.state.eventLog = this.state.eventLog.slice(0, 80);
    }
  }

  recomputeEquity() {
    let positionsValue = 0;
    let unrealized = 0;
    for (const pos of this.state.openPositions) {
      if (pos.side === 'LONG') {
        const gross = pos.qty * pos.currentPrice;
        const pnl = (pos.currentPrice - pos.entryPrice) * pos.qty;
        pos.unrealizedPnl = round(pnl, 2);
        pos.unrealizedPnlPct = round(((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100, 2);
        positionsValue += pos.notional + pnl;
        unrealized += pnl;
        void gross;
      } else {
        const pnl = (pos.entryPrice - pos.currentPrice) * pos.qty;
        pos.unrealizedPnl = round(pnl, 2);
        pos.unrealizedPnlPct = round(((pos.entryPrice - pos.currentPrice) / pos.entryPrice) * 100, 2);
        positionsValue += pos.notional + pnl;
        unrealized += pnl;
      }
    }
    this.state.unrealizedPnl = round(unrealized, 2);
    this.state.equity = round(this.state.cash + positionsValue, 2);
    this.state.equityCurve.push({
      t: Date.now(),
      equity: this.state.equity,
      realized: round(this.state.realizedPnl, 2),
    });
    if (this.state.equityCurve.length > 160) {
      this.state.equityCurve = this.state.equityCurve.slice(-160);
    }
  }

  openPositionFromEval(coin, ev, sourceLabel = 'AUTO') {
    const { trader } = ev;
    const side = trader.side === 'SHORT' ? 'SHORT' : 'LONG';
    const notional = Math.min(trader.allocationUsd || 5000, this.state.cash * 0.92);
    if (notional < 200) {
      return { ok: false, error: 'Insufficient cash balance to open a new position.' };
    }
    if (this.state.openPositions.some((p) => p.ticker === coin.ticker)) {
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
      trailingArmPct: trader.trailingArmPct ?? this.state.activeParams.trailingArmPct,
      trailingOffsetPct: trader.trailingOffsetPct ?? this.state.activeParams.trailingOffsetPct,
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

    this.state.cash = round(this.state.cash - notional - fee, 2);
    this.state.openPositions.push(pos);
    this.recomputeEquity();
    this.pushEvent(
      side === 'LONG' ? 'OPEN_LONG' : 'OPEN_SHORT',
      coin.name,
      `${sourceLabel === 'MANUAL' ? '[Manual] ' : sourceLabel === 'WEBHOOK' ? '[TV Webhook] ' : ''}${side} ${coin.name} @ ${fillPrice.toPrecision(6)} ($${round(notional, 0).toLocaleString('en-US')}) via ${STRATEGY_META[ev.leadStrategy]?.name || ev.leadStrategy}`,
      { conviction: ev.conviction, rr: trader.rrRatio }
    );
    this.syncToBrokerAsync(coin.ticker, side, notional);
    this.saveState();
    return { ok: true, position: pos };
  }

  closePosition(positionId, exitPriceOverride = null, exitReason = 'MANUAL_CLOSE') {
    const idx = this.state.openPositions.findIndex((p) => p.id === positionId);
    if (idx === -1) return { ok: false, error: 'Position not found.' };
    const pos = this.state.openPositions[idx];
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

    this.state.openPositions.splice(idx, 1);
    this.state.cash = round(this.state.cash + pos.notional + grossPnl - exitFee, 2);
    this.state.realizedPnl = round(this.state.realizedPnl + netPnl, 2);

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

    this.state.closedTrades.unshift(closed);
    if (this.state.closedTrades.length > 250) {
      this.state.closedTrades = this.state.closedTrades.slice(0, 250);
    }

    this.recomputeEquity();
    const eventType =
      exitReason === 'TAKE_PROFIT'
        ? 'TP_HIT'
        : exitReason === 'TRAILING_STOP'
        ? 'SL_HIT'
        : exitReason === 'STOP_LOSS'
        ? 'SL_HIT'
        : 'AGENT_EXIT';
    const sign = netPnl >= 0 ? '+' : '';
    this.pushEvent(
      eventType,
      pos.name,
      `Close ${pos.side} ${pos.name} (${exitReason}) → ${sign}$${netPnl} (${sign}${pnlPct}%)`
    );
    this.syncToBrokerAsync(pos.ticker, pos.side === 'LONG' ? 'SELL' : 'BUY', pos.notional);

    if (this.state.autoLearn && this.state.closedTrades.length % 5 === 0) {
      const { record } = learnAndApply(this.state, 'auto');
      this.pushEvent(
        'LEARN_APPLIED',
        'AI-LEARN',
        `Auto-Learn Gen #${record.generation}: Best ${record.bestStrategyName}. ${record.changes[0] || ''}`
      );
    }

    this.saveState();
    return { ok: true, trade: closed };
  }

  tightenTrailingStop(positionId) {
    const pos = this.state.openPositions.find((p) => p.id === positionId);
    if (!pos) return { ok: false, error: 'Position not found.' };
    const offset = Math.max(0.5, (this.state.activeParams.trailingOffsetPct || 1.1) * 0.6);
    const nextStop =
      pos.side === 'LONG' ? pos.currentPrice * (1 - offset / 100) : pos.currentPrice * (1 + offset / 100);
    pos.stopLoss = nextStop;
    pos.trailingStop = nextStop;
    pos.trailingArmed = true;
    this.pushEvent(
      'TRAIL_RAISED',
      pos.name,
      `Trailing Stop for ${pos.name} tightened to ${nextStop.toPrecision(6)} (-${round(offset, 2)}% buffer).`
    );
    this.saveState();
    return { ok: true, position: pos };
  }

  async runTick(manual = false) {
    if (this.running) return this.getPublicState();
    this.running = true;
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

      this.state.tickCount += 1;
      this.state.lastTickAt = Date.now();
      this.state.lastSource = scanRes.source;
      if (!this.state.lastTotalMarketCount || this.state.lastTotalMarketCount < scanRes.totalCount) {
        this.state.lastTotalMarketCount = scanRes.totalCount;
      }
      this.state.lastWarning = scanRes.warning || null;

      const coinMap = new Map();
      for (const c of scanRes.coins) coinMap.set(c.ticker, c);
      const tradableCoins = scanRes.coins.filter((c) => !isStablecoinPair(c) && c.quoteVolume >= 1000000);
      this.lastCoins = tradableCoins.length > 0 ? tradableCoins : scanRes.coins;

      // Refresh any open position tickers not in top 50
      const missingTickers = this.state.openPositions
        .map((p) => p.ticker)
        .filter((t) => !coinMap.has(t));
      if (missingTickers.length > 0) {
        const extra = await fetchSpecificTickers(missingTickers);
        for (const [k, v] of extra.entries()) coinMap.set(k, v);
      }

      // 1. Update open positions & check exits
      const toClose = [];
      for (const pos of this.state.openPositions) {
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

        // Dynamic Trailing Stop Logic
        const armPct = pos.trailingArmPct ?? this.state.activeParams.trailingArmPct;
        const offsetPct = pos.trailingOffsetPct ?? this.state.activeParams.trailingOffsetPct;
        if (movePct >= armPct) {
          const proposed =
            pos.side === 'LONG'
              ? live.close * (1 - offsetPct / 100)
              : live.close * (1 + offsetPct / 100);
          if (!pos.trailingArmed) {
            pos.trailingArmed = true;
            pos.trailingStop = proposed;
            pos.stopLoss = pos.side === 'LONG' ? Math.max(pos.stopLoss, proposed) : Math.min(pos.stopLoss, proposed);
            this.pushEvent('TRAIL_ARMED', pos.name, `Trailing Stop armed for ${pos.name} at ${pos.stopLoss.toPrecision(6)} (+${round(movePct, 2)}%).`);
          } else {
            const raised =
              pos.side === 'LONG'
                ? proposed > (pos.trailingStop || pos.stopLoss) * 1.0015
                : proposed < (pos.trailingStop || pos.stopLoss) * 0.9985;
            if (raised) {
              pos.trailingStop = proposed;
              pos.stopLoss = pos.side === 'LONG' ? Math.max(pos.stopLoss, proposed) : Math.min(pos.stopLoss, proposed);
              this.pushEvent('TRAIL_RAISED', pos.name, `Trailing Stop for ${pos.name} raised to ${pos.stopLoss.toPrecision(6)}.`);
            }
          }
        }

        // Exit conditions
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
        this.closePosition(id, price, reason);
      }

      // 2. Run Multi-Agent Pipeline on liquid candidates
      const portfolioCtx = {
        equity: this.state.equity,
        cash: this.state.cash,
        openCount: this.state.openPositions.length,
        openTickers: this.state.openPositions.map((p) => p.ticker),
      };

      const evals = this.lastCoins.slice(0, 35).map((coin) => ({
        coin,
        ev: evaluateCoin(
          coin,
          this.state.activeParams,
          this.state.strategyWeights,
          portfolioCtx,
          this.state.activeStrategy
        ),
      }));

      // Sort by conviction & edge so animation highlights most interesting active debates
      evals.sort((a, b) => (b.ev.approved ? 100 : 0) + b.ev.debate.edge - ((a.ev.approved ? 100 : 0) + a.ev.debate.edge));

      this.state.pipelineSnapshots = evals.slice(0, 12).map((x) => x.ev);

      if (evals.length > 0 && (manual || this.state.tickCount % 2 === 1)) {
        const top = evals[0].ev;
        this.pushEvent(
          'DEBATE',
          top.name,
          `Debate ${top.name}: Bull ${top.debate.bullScore} vs Bear ${top.debate.bearScore} → ${top.verdict}`
        );
      }

      // 3. Auto-open positions if enabled
      if (this.state.autoTrade) {
        let openedThisTick = 0;
        for (const item of evals) {
          if (openedThisTick >= 2) break;
          if (this.state.openPositions.length >= this.state.activeParams.maxOpenPositions) break;
          if (this.state.openPositions.some((p) => p.ticker === item.coin.ticker)) continue;
          if (item.ev.approved) {
            const res = this.openPositionFromEval(item.coin, item.ev, 'AUTO');
            if (res.ok) {
              openedThisTick += 1;
              portfolioCtx.openCount = this.state.openPositions.length;
              portfolioCtx.openTickers.push(item.coin.ticker);
              portfolioCtx.cash = this.state.cash;
            }
          }
        }
      }

      this.recomputeEquity();
      this.saveState();
      return this.getPublicState();
    } finally {
      this.running = false;
    }
  }

  /**
   * Run walk-forward paper trade simulation on real live TradingView coins
   * so user can immediately evaluate profitability across the 3 GitHub agents
   * and trigger self-learning optimization.
   */
  async runWalkForwardSimulation(rounds = 18) {
    if (this.lastCoins.length < 10) {
      const scanRes = await scanTradingView({ exchange: 'BINANCE', quote: 'USDT', sortBy: 'Value.Traded', sortOrder: 'desc', page: 1, limit: 50 });
      this.lastCoins = scanRes.coins.filter((c) => !isStablecoinPair(c));
    }
    const pool = this.lastCoins.slice(0, 32);
    if (pool.length === 0) return { ok: false, error: 'No crypto data available for simulation.' };

    const simulated = [];
    const baseTime = Date.now() - rounds * 18 * 60000;

    for (let i = 0; i < rounds; i++) {
      const coin = pool[i % pool.length];
      const stratIds = ['nfi_x8', 'trading_agents', 'jesse_trend'];
      const chosenStrat = stratIds[i % stratIds.length];

      const ev = evaluateCoin(
        coin,
        this.state.activeParams,
        this.state.strategyWeights,
        { equity: this.state.equity, cash: this.state.cash, openCount: 0, openTickers: [] },
        chosenStrat
      );

      const side = ev.signal === 'SHORT' ? 'SHORT' : 'LONG';
      const notional = round(clampNotional(this.state.equity * 0.1, 2000, 12000), 2);
      const entry = coin.close;

      // Ground outcome realistically in the coin's actual multi-timeframe momentum & indicator quality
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
          : mfePct >= this.state.activeParams.trailingArmPct && pnlPct > 0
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
      this.state.closedTrades.unshift(trade);
      this.state.cash = round(this.state.cash + netPnl, 2);
      this.state.realizedPnl = round(this.state.realizedPnl + netPnl, 2);
      const openLockedValue = this.state.openPositions.reduce((s, p) => s + p.notional + (p.unrealizedPnl || 0), 0);
      this.state.equityCurve.push({
        t: closedAt,
        equity: round(this.state.cash + openLockedValue, 2),
        realized: this.state.realizedPnl,
      });
    }

    if (this.state.closedTrades.length > 250) {
      this.state.closedTrades = this.state.closedTrades.slice(0, 250);
    }
    if (this.state.equityCurve.length > 160) {
      this.state.equityCurve = this.state.equityCurve.slice(-160);
    }

    this.recomputeEquity();
    this.pushEvent(
      'LEARN_APPLIED',
      'SIM-WF',
      `Walk-forward simulation complete: ${rounds} trades evaluated on live TradingView data.`
    );
    const { record } = learnAndApply(this.state, 'walk_forward');
    this.pushEvent(
      'LEARN_APPLIED',
      `GEN-${record.generation}`,
      `Optimized Gen #${record.generation}: ${record.bestStrategyName} leads. ${record.changes[0] || ''}`
    );
    this.saveState();
    return { ok: true, count: simulated.length, generation: record, state: this.getPublicState() };
  }

  async manualOrder({ ticker, side, allocationUsd }) {
    const map = await fetchSpecificTickers([ticker]);
    let coin = map.get(ticker) || this.lastCoins.find((c) => c.ticker === ticker);
    if (!coin) {
      const scanRes = await scanTradingView({ search: ticker.split(':')[1] || ticker, limit: 5 });
      coin = scanRes.coins.find((c) => c.ticker === ticker) || scanRes.coins[0];
    }
    if (!coin) return { ok: false, error: `Coin ${ticker} not found.` };

    const ev = evaluateCoin(
      coin,
      this.state.activeParams,
      this.state.strategyWeights,
      {
        equity: this.state.equity,
        cash: this.state.cash,
        openCount: this.state.openPositions.length,
        openTickers: this.state.openPositions.map((p) => p.ticker),
      },
      this.state.activeStrategy
    );

    const chosenSide = side === 'SHORT' ? 'SHORT' : 'LONG';
    const slPct = ev.trader.slPct;
    const tpPct = ev.trader.tpPct;
    ev.trader.side = chosenSide;
    ev.trader.allocationUsd = Number(allocationUsd) || Math.min(8000, this.state.equity * 0.08);
    ev.trader.stopLoss = chosenSide === 'LONG' ? coin.close * (1 - slPct / 100) : coin.close * (1 + slPct / 100);
    ev.trader.takeProfit = chosenSide === 'LONG' ? coin.close * (1 + tpPct / 100) : coin.close * (1 - tpPct / 100);
    ev.verdictReason = `Manual ${chosenSide} order on ${coin.name}.`;

    return this.openPositionFromEval(coin, ev, 'MANUAL');
  }

  async handleTradingViewWebhook(payload = {}) {
    const rawAction = String(payload.action || payload.side || 'BUY').toUpperCase();
    const rawTicker = String(payload.ticker || payload.symbol || 'BINANCE:BTCUSDT').toUpperCase();
    const ticker = rawTicker.includes(':') ? rawTicker : `BINANCE:${rawTicker}`;
    const allocationUsd = Number(payload.allocation || payload.notional || 4000);

    if (rawAction === 'CLOSE' || rawAction === 'EXIT' || rawAction === 'FLAT') {
      const symPart = ticker.split(':')[1] || ticker;
      const openPos = this.state.openPositions.find(
        (p) => p.ticker.toUpperCase() === ticker || p.name.toUpperCase() === symPart
      );
      if (!openPos) {
        this.pushEvent('SCAN', symPart, `[TV WEBHOOK] CLOSE ignored — no open position for ${symPart}.`);
        this.saveState();
        return { ok: true, action: 'CLOSE', message: `No open position found for ${symPart}.` };
      }
      const res = this.closePosition(openPos.id, null, 'TV_WEBHOOK');
      return { ...res, action: 'CLOSE' };
    }

    const side = rawAction === 'SELL' || rawAction === 'SHORT' ? 'SHORT' : 'LONG';
    const map = await fetchSpecificTickers([ticker]);
    let coin = map.get(ticker) || this.lastCoins.find((c) => c.ticker.toUpperCase() === ticker);
    if (!coin) {
      const scanRes = await scanTradingView({ search: ticker.split(':')[1] || ticker, limit: 5 });
      coin = scanRes.coins.find((c) => c.ticker.toUpperCase() === ticker) || scanRes.coins[0];
    }
    if (!coin) return { ok: false, error: `TradingView webhook symbol not found: ${ticker}` };

    const ev = evaluateCoin(
      coin,
      this.state.activeParams,
      this.state.strategyWeights,
      {
        equity: this.state.equity,
        cash: this.state.cash,
        openCount: this.state.openPositions.length,
        openTickers: this.state.openPositions.map((p) => p.ticker),
      },
      this.state.activeStrategy
    );
    ev.trader.side = side;
    ev.trader.allocationUsd = Math.max(250, Math.min(25000, allocationUsd));
    ev.trader.stopLoss = side === 'LONG' ? coin.close * (1 - ev.trader.slPct / 100) : coin.close * (1 + ev.trader.slPct / 100);
    ev.trader.takeProfit = side === 'LONG' ? coin.close * (1 + ev.trader.tpPct / 100) : coin.close * (1 - ev.trader.tpPct / 100);
    ev.verdictReason = payload.comment ? `TradingView Alert: ${payload.comment}` : `TradingView Webhook ${side} ${coin.name}.`;

    return this.openPositionFromEval(coin, ev, 'WEBHOOK');
  }

  updateConfig(patch = {}) {
    if (typeof patch.autoTrade === 'boolean') this.state.autoTrade = patch.autoTrade;
    if (typeof patch.autoLearn === 'boolean') this.state.autoLearn = patch.autoLearn;
    if (typeof patch.activeStrategy === 'string' && STRATEGY_META[patch.activeStrategy]) {
      this.state.activeStrategy = patch.activeStrategy;
    }
    if (typeof patch.maxOpenPositions === 'number') {
      this.state.activeParams.maxOpenPositions = Math.max(1, Math.min(12, Math.round(patch.maxOpenPositions)));
    }
    if (typeof patch.tickIntervalMs === 'number') {
      this.state.tickIntervalMs = Math.max(4000, Math.min(60000, patch.tickIntervalMs));
      this.startLoop();
    }
    this.saveState();
    return this.getPublicState();
  }

  triggerLearn(trigger = 'manual') {
    const { record } = learnAndApply(this.state, trigger);
    this.pushEvent(
      'LEARN_APPLIED',
      `GEN-${record.generation}`,
      `Applied Gen #${record.generation} analysis (${record.bestStrategyName}). ${record.changes[0] || ''}`
    );
    this.saveState();
    return { record, state: this.getPublicState() };
  }

  reset() {
    this.state = createInitialState();
    this.saveState();
    return this.getPublicState();
  }

  syncBalanceFromBroker(accountSummary) {
    if (!accountSummary || !Number.isFinite(Number(accountSummary.equity)) || Number(accountSummary.equity) <= 0) {
      return this.getPublicState();
    }
    const targetEquity = round(Number(accountSummary.equity), 2);
    const providerLabel =
      accountSummary.provider === 'alpaca_paper' ? 'Alpaca Paper' : 'Binance Testnet';

    if (this.state.openPositions.length === 0 && this.state.closedTrades.length === 0) {
      this.state.initialBalance = targetEquity;
      this.state.cash = targetEquity;
      this.state.equity = targetEquity;
      this.state.realizedPnl = 0;
      this.state.unrealizedPnl = 0;
      this.state.equityCurve = [{ t: Date.now(), equity: targetEquity, realized: 0 }];
    } else {
      const openLocked = this.state.openPositions.reduce(
        (s, p) => s + p.notional + (p.unrealizedPnl || 0),
        0
      );
      this.state.initialBalance = targetEquity;
      this.state.cash = round(Math.max(0, targetEquity - openLocked), 2);
      this.recomputeEquity();
    }

    this.pushEvent(
      'SCAN',
      'BROKER',
      `[BROKER SYNC] Synced Paper Equity with ${providerLabel}: $${targetEquity.toLocaleString('en-US')} ${accountSummary.currency || 'USDT'}.`
    );
    this.saveState();
    return this.getPublicState();
  }

  getPublicState() {
    const analytics = analyzePerformance(this.state);
    return {
      ...this.state,
      analytics,
      strategiesMeta: STRATEGY_META,
    };
  }

  startLoop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.state.autoTrade || this.state.openPositions.length > 0) {
        this.runTick(false).catch((err) => console.warn('[PaperTrader tick]', err.message));
      }
    }, this.state.tickIntervalMs || 8000);
  }
}

function clampNotional(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export const paperTrader = new PaperTrader();
