const TV_SCAN_URL = 'https://scanner.tradingview.com/crypto/scan';

export const FULL_COLUMNS = [
  'name',
  'description',
  'exchange',
  'close',
  'change',
  'change|5',
  'change|15',
  'change|60',
  'change|240',
  'volume',
  'Value.Traded',
  'market_cap_calc',
  'Recommend.All',
  'Recommend.MA',
  'Recommend.Other',
  'RSI',
  'RSI|5',
  'RSI|15',
  'RSI|60',
  'RSI|240',
  'MACD.macd',
  'MACD.signal',
  'MACD.macd|15',
  'MACD.signal|15',
  'MACD.macd|60',
  'MACD.signal|60',
  'ADX',
  'ADX|60',
  'EMA20',
  'EMA50',
  'EMA200',
  'EMA20|60',
  'EMA50|60',
  'BB.lower',
  'BB.upper',
  'SMA20',
  'Volatility.D',
  'ATR',
  'high',
  'low',
  'open',
];

const CORE_COLUMNS = [
  'name',
  'description',
  'exchange',
  'close',
  'change',
  'volume',
  'Value.Traded',
  'market_cap_calc',
  'Recommend.All',
  'Recommend.MA',
  'Recommend.Other',
  'RSI',
  'MACD.macd',
  'MACD.signal',
  'ADX',
  'EMA20',
  'EMA50',
  'EMA200',
  'BB.lower',
  'BB.upper',
  'SMA20',
  'Volatility.D',
  'ATR',
  'high',
  'low',
  'open',
];

const ALLOWED_SORT_FIELDS = new Set([
  'Value.Traded',
  'market_cap_calc',
  'volume',
  'close',
  'change',
  'change|5',
  'change|15',
  'change|60',
  'change|240',
  'Recommend.All',
  'RSI',
  'RSI|15',
  'RSI|60',
  'ADX',
  'ADX|60',
  'Volatility.D',
  'name',
]);

const cache = new Map();
const CACHE_TTL_MS = 4000;
let lastSuccessfulCoins = [];

function toNum(v, fallback = null) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return fallback;
}

export function getRatingLabel(score) {
  if (score === null || score === undefined) return 'NEUTRAL';
  if (score >= 0.5) return 'STRONG_BUY';
  if (score >= 0.1) return 'BUY';
  if (score <= -0.5) return 'STRONG_SELL';
  if (score <= -0.1) return 'SELL';
  return 'NEUTRAL';
}

function mapRow(item, columns) {
  const raw = {};
  const vals = Array.isArray(item.d) ? item.d : [];
  for (let i = 0; i < columns.length; i++) {
    raw[columns[i]] = vals[i] ?? null;
  }

  const fullSymbol = String(item.s || '');
  const [symExchange, symName] = fullSymbol.includes(':')
    ? fullSymbol.split(':')
    : ['UNKNOWN', fullSymbol];

  const close = toNum(raw.close, 0);
  const volume = toNum(raw.volume, 0);
  const valueTraded = toNum(raw['Value.Traded'], null);
  const quoteVolume = valueTraded !== null && valueTraded > 0 ? valueTraded : volume * close;
  const recommendAll = toNum(raw['Recommend.All'], 0);
  const atr = toNum(raw.ATR, close * (toNum(raw['Volatility.D'], 3.5) / 100));

  return {
    ticker: fullSymbol,
    name: String(raw.name || symName || ''),
    description: String(raw.description || symName || ''),
    exchange: String(raw.exchange || symExchange || ''),
    close,
    open: toNum(raw.open, close),
    high: toNum(raw.high, close),
    low: toNum(raw.low, close),
    change: toNum(raw.change, 0),
    change5m: toNum(raw['change|5'], toNum(raw.change, 0) * 0.12),
    change15m: toNum(raw['change|15'], toNum(raw.change, 0) * 0.25),
    change1h: toNum(raw['change|60'], toNum(raw.change, 0) * 0.45),
    change4h: toNum(raw['change|240'], toNum(raw.change, 0) * 0.72),
    volume,
    quoteVolume,
    marketCap: toNum(raw.market_cap_calc, null),
    recommendAll,
    recommendMA: toNum(raw['Recommend.MA'], recommendAll),
    recommendOther: toNum(raw['Recommend.Other'], recommendAll),
    ratingLabel: getRatingLabel(recommendAll),
    rsi: toNum(raw.RSI, 50),
    rsi5m: toNum(raw['RSI|5'], toNum(raw.RSI, 50)),
    rsi15m: toNum(raw['RSI|15'], toNum(raw.RSI, 50)),
    rsi1h: toNum(raw['RSI|60'], toNum(raw.RSI, 50)),
    rsi4h: toNum(raw['RSI|240'], toNum(raw.RSI, 50)),
    macd: toNum(raw['MACD.macd'], 0),
    macdSignal: toNum(raw['MACD.signal'], 0),
    macd15m: toNum(raw['MACD.macd|15'], toNum(raw['MACD.macd'], 0)),
    macdSignal15m: toNum(raw['MACD.signal|15'], toNum(raw['MACD.signal'], 0)),
    macd1h: toNum(raw['MACD.macd|60'], toNum(raw['MACD.macd'], 0)),
    macdSignal1h: toNum(raw['MACD.signal|60'], toNum(raw['MACD.signal'], 0)),
    adx: toNum(raw.ADX, 20),
    adx1h: toNum(raw['ADX|60'], toNum(raw.ADX, 20)),
    ema20: toNum(raw.EMA20, close),
    ema50: toNum(raw.EMA50, close),
    ema200: toNum(raw.EMA200, close),
    ema20_1h: toNum(raw['EMA20|60'], toNum(raw.EMA20, close)),
    ema50_1h: toNum(raw['EMA50|60'], toNum(raw.EMA50, close)),
    bbLower: toNum(raw['BB.lower'], close * 0.96),
    bbUpper: toNum(raw['BB.upper'], close * 1.04),
    sma20: toNum(raw.SMA20, close),
    volatilityD: toNum(raw['Volatility.D'], 3.5),
    atr: atr > 0 ? atr : close * 0.025,
  };
}

function buildFilters({ search, exchange, quote, rating, minVolume }) {
  const filters = [{ left: 'close', operation: 'greater', right: 0 }];

  if (exchange && exchange !== 'ALL') {
    filters.push({ left: 'exchange', operation: 'equal', right: exchange.toUpperCase() });
  }

  if (quote && quote !== 'ALL') {
    filters.push({ left: 'name', operation: 'match', right: `${quote.toUpperCase()}$` });
  }

  if (search && search.trim()) {
    const clean = search.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    if (clean) {
      filters.push({ left: 'name', operation: 'match', right: clean });
    }
  }

  if (rating && rating !== 'ALL') {
    if (rating === 'STRONG_BUY') filters.push({ left: 'Recommend.All', operation: 'egreater', right: 0.5 });
    if (rating === 'BUY') filters.push({ left: 'Recommend.All', operation: 'in_range', right: [0.1, 0.5] });
    if (rating === 'NEUTRAL') filters.push({ left: 'Recommend.All', operation: 'in_range', right: [-0.1, 0.1] });
    if (rating === 'SELL') filters.push({ left: 'Recommend.All', operation: 'in_range', right: [-0.5, -0.1] });
    if (rating === 'STRONG_SELL') filters.push({ left: 'Recommend.All', operation: 'eless', right: -0.5 });
  }

  if (typeof minVolume === 'number' && minVolume > 0) {
    filters.push({ left: 'Value.Traded', operation: 'greater', right: minVolume });
  }

  return filters;
}

async function postTradingView(payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(TV_SCAN_URL, {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Origin: 'https://www.tradingview.com',
        Referer: 'https://www.tradingview.com/',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`TradingView HTTP ${res.status}: ${errText.slice(0, 240)}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchBinanceFallback(limit = 60, search = '') {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/24hr', {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
    const list = await res.json();
    const q = (search || '').trim().toUpperCase();
    const usdt = list
      .filter((t) => String(t.symbol).endsWith('USDT') && Number(t.quoteVolume) > 100000)
      .filter((t) => !q || String(t.symbol).includes(q))
      .sort((a, b) => Number(b.quoteVolume) - Number(a.quoteVolume));

    const coins = usdt.slice(0, limit).map((t) => {
      const close = Number(t.lastPrice) || 0;
      const change = Number(t.priceChangePercent) || 0;
      const high = Number(t.highPrice) || close;
      const low = Number(t.lowPrice) || close;
      const open = Number(t.openPrice) || close;
      const volPct = close > 0 ? ((high - low) / close) * 100 : 3;
      const rsi = Math.max(18, Math.min(84, 50 + change * 2.1));
      const rec = Math.max(-0.9, Math.min(0.9, change / 10));
      return {
        ticker: `BINANCE:${t.symbol}`,
        name: t.symbol,
        description: `${t.symbol.replace(/USDT$/, '')} / TetherUS`,
        exchange: 'BINANCE',
        close,
        open,
        high,
        low,
        change,
        change5m: change * 0.1,
        change15m: change * 0.22,
        change1h: change * 0.42,
        change4h: change * 0.68,
        volume: Number(t.volume) || 0,
        quoteVolume: Number(t.quoteVolume) || 0,
        marketCap: null,
        recommendAll: rec,
        recommendMA: rec * 0.9,
        recommendOther: rec * 0.6,
        ratingLabel: getRatingLabel(rec),
        rsi,
        rsi5m: Math.max(15, Math.min(88, rsi + (Math.random() - 0.5) * 4)),
        rsi15m: Math.max(15, Math.min(88, rsi + (Math.random() - 0.5) * 3)),
        rsi1h: rsi,
        rsi4h: Math.max(20, Math.min(80, 50 + change * 1.4)),
        macd: change * close * 0.0005,
        macdSignal: change * close * 0.0003,
        macd15m: change * close * 0.0004,
        macdSignal15m: change * close * 0.00025,
        macd1h: change * close * 0.0005,
        macdSignal1h: change * close * 0.0003,
        adx: Math.min(55, 16 + Math.abs(change) * 2.5),
        adx1h: Math.min(55, 16 + Math.abs(change) * 2.2),
        ema20: close * (1 - change * 0.003),
        ema50: close * (1 - change * 0.006),
        ema200: close * (1 - change * 0.01),
        ema20_1h: close * (1 - change * 0.0025),
        ema50_1h: close * (1 - change * 0.005),
        bbLower: low,
        bbUpper: high,
        sma20: close * (1 - change * 0.003),
        volatilityD: Math.max(0.8, volPct),
        atr: Math.max(close * 0.01, (high - low) * 0.35),
      };
    });

    return {
      source: 'binance_fallback',
      totalCount: usdt.length,
      coins,
      fetchedAt: Date.now(),
      warning: 'TradingView scanner is unreachable; displaying live Binance 24h fallback.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildOfflineFallback(search = '', page = 1, limit = 50) {
  const seeds = [
    ['BINANCE:BTCUSDT', 'BTCUSDT', 'Bitcoin / TetherUS', 96420, 2.35, 3420000000, 1890000000000, 61.5, 31.2, 0.58, 3.1],
    ['BINANCE:ETHUSDT', 'ETHUSDT', 'Ethereum / TetherUS', 3485, 3.12, 1980000000, 420000000000, 63.1, 29.4, 0.54, 3.8],
    ['BINANCE:SOLUSDT', 'SOLUSDT', 'Solana / TetherUS', 214.6, 5.42, 1240000000, 102000000000, 66.2, 36.8, 0.68, 5.4],
    ['BINANCE:BNBUSDT', 'BNBUSDT', 'BNB / TetherUS', 712.4, 1.48, 510000000, 103000000000, 56.4, 24.5, 0.38, 2.7],
    ['BINANCE:XRPUSDT', 'XRPUSDT', 'XRP / TetherUS', 2.41, 4.15, 1450000000, 138000000000, 59.8, 33.1, 0.49, 6.2],
    ['BINANCE:DOGEUSDT', 'DOGEUSDT', 'Dogecoin / TetherUS', 0.362, -1.85, 890000000, 53000000000, 42.1, 27.6, -0.24, 5.9],
    ['BINANCE:ADAUSDT', 'ADAUSDT', 'Cardano / TetherUS', 0.942, 2.81, 410000000, 33000000000, 54.3, 25.1, 0.31, 4.9],
    ['BINANCE:AVAXUSDT', 'AVAXUSDT', 'Avalanche / TetherUS', 41.8, 3.74, 360000000, 17100000000, 58.6, 28.9, 0.44, 5.1],
    ['BINANCE:LINKUSDT', 'LINKUSDT', 'Chainlink / TetherUS', 24.6, 6.18, 530000000, 15400000000, 64.5, 34.7, 0.62, 5.7],
    ['BINANCE:SUIUSDT', 'SUIUSDT', 'Sui / TetherUS', 4.32, 7.25, 680000000, 12800000000, 67.8, 38.4, 0.71, 6.9],
    ['BINANCE:ARBUSDT', 'ARBUSDT', 'Arbitrum / TetherUS', 0.89, -2.42, 240000000, 3700000000, 33.4, 26.2, -0.35, 5.3],
    ['BINANCE:OPUSDT', 'OPUSDT', 'Optimism / TetherUS', 2.04, 1.92, 185000000, 2650000000, 48.2, 22.8, 0.16, 4.8],
    ['BINANCE:INJUSDT', 'INJUSDT', 'Injective / TetherUS', 26.3, 4.08, 210000000, 2580000000, 57.1, 30.5, 0.45, 5.5],
    ['BINANCE:RENDERUSDT', 'RENDERUSDT', 'Render / TetherUS', 8.15, 5.05, 195000000, 4200000000, 60.4, 31.9, 0.52, 6.0],
    ['BINANCE:NEARUSDT', 'NEARUSDT', 'NEAR / TetherUS', 6.12, -3.14, 290000000, 7400000000, 36.2, 29.1, -0.42, 5.6],
    ['BINANCE:APTUSDT', 'APTUSDT', 'Aptos / TetherUS', 10.45, 2.22, 225000000, 5900000000, 52.8, 23.4, 0.28, 4.7],
    ['BINANCE:AAVEUSDT', 'AAVEUSDT', 'Aave / TetherUS', 328.4, 4.66, 310000000, 4900000000, 62.7, 32.8, 0.56, 4.9],
    ['BINANCE:PEPEUSDT', 'PEPEUSDT', 'Pepe / TetherUS', 0.0000184, -4.1, 780000000, 7700000000, 31.5, 34.2, -0.51, 8.8],
    ['BINANCE:FETUSDT', 'FETUSDT', 'Fetch.ai / TetherUS', 1.62, 3.85, 260000000, 4050000000, 55.9, 27.9, 0.37, 6.1],
    ['BINANCE:DOTUSDT', 'DOTUSDT', 'Polkadot / TetherUS', 7.82, 0.94, 175000000, 11900000000, 49.4, 19.6, 0.08, 3.9],
  ];

  const q = (search || '').trim().toUpperCase();
  const baseCoins = lastSuccessfulCoins.length > 0 ? lastSuccessfulCoins : seeds.map((s) => {
    const [ticker, name, description, basePrice, change, qv, mcap, rsi, adx, rec, vol] = s;
    const jitter = 1 + (Math.random() - 0.5) * 0.004;
    const close = basePrice * jitter;
    return {
      ticker,
      name,
      description,
      exchange: ticker.split(':')[0],
      close,
      open: close / (1 + change / 100),
      high: close * (1 + vol / 200),
      low: close * (1 - vol / 200),
      change,
      change5m: change * 0.14 + (Math.random() - 0.5) * 0.4,
      change15m: change * 0.28 + (Math.random() - 0.5) * 0.6,
      change1h: change * 0.48,
      change4h: change * 0.72,
      volume: qv / close,
      quoteVolume: qv,
      marketCap: mcap,
      recommendAll: rec,
      recommendMA: rec * 0.95,
      recommendOther: rec * 0.65,
      ratingLabel: getRatingLabel(rec),
      rsi,
      rsi5m: Math.max(18, Math.min(85, rsi + (Math.random() - 0.5) * 5)),
      rsi15m: Math.max(18, Math.min(85, rsi - 2.4 + (Math.random() - 0.5) * 4)),
      rsi1h: rsi,
      rsi4h: Math.max(22, Math.min(80, rsi - 1.5)),
      macd: change * close * 0.0005,
      macdSignal: change * close * 0.0003,
      macd15m: change * close * 0.0004,
      macdSignal15m: change * close * 0.0002,
      macd1h: change * close * 0.0005,
      macdSignal1h: change * close * 0.00028,
      adx,
      adx1h: adx + 1.5,
      ema20: close * (1 - change * 0.003),
      ema50: close * (1 - change * 0.006),
      ema200: close * (1 - change * 0.011),
      ema20_1h: close * (1 - change * 0.0022),
      ema50_1h: close * (1 - change * 0.0052),
      bbLower: close * (1 - vol / 160),
      bbUpper: close * (1 + vol / 160),
      sma20: close * (1 - change * 0.003),
      volatilityD: vol,
      atr: close * (vol / 180),
    };
  });

  const filtered = baseCoins.filter((c) => !q || c.name.includes(q) || c.description.toUpperCase().includes(q));
  const start = (page - 1) * limit;
  return {
    source: 'offline_sim',
    totalCount: filtered.length,
    coins: filtered.slice(start, start + limit),
    fetchedAt: Date.now(),
    warning: 'Offline fallback active — connection to scanner.tradingview.com failed.',
  };
}

export async function scanTradingView(options = {}) {
  const {
    search = '',
    exchange = 'ALL',
    quote = 'ALL',
    rating = 'ALL',
    sortBy = 'Value.Traded',
    sortOrder = 'desc',
    page = 1,
    limit = 50,
    minVolume = 0,
    bypassCache = false,
  } = options;

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);
  const safeSortBy = ALLOWED_SORT_FIELDS.has(sortBy) ? sortBy : 'Value.Traded';
  const safeSortOrder = sortOrder === 'asc' ? 'asc' : 'desc';

  const cacheKey = JSON.stringify({ search, exchange, quote, rating, safeSortBy, safeSortOrder, safePage, safeLimit, minVolume });
  if (!bypassCache && cache.has(cacheKey)) {
    const entry = cache.get(cacheKey);
    if (Date.now() - entry.at < CACHE_TTL_MS) {
      return entry.data;
    }
  }

  const start = (safePage - 1) * safeLimit;
  const end = start + safeLimit;
  const filters = buildFilters({ search, exchange, quote, rating, minVolume });

  const makePayload = (columns) => ({
    filter: filters,
    options: { lang: 'en' },
    markets: ['crypto'],
    symbols: { query: { types: [] }, tickers: [] },
    columns,
    sort: { sortBy: safeSortBy, sortOrder: safeSortOrder },
    range: [start, end],
  });

  try {
    let usedCols = FULL_COLUMNS;
    let json;
    try {
      json = await postTradingView(makePayload(FULL_COLUMNS));
    } catch (err) {
      if (err.status === 400) {
        console.warn('[TradingView] Full column payload rejected (400), retrying CORE_COLUMNS:', err.message);
        usedCols = CORE_COLUMNS;
        json = await postTradingView(makePayload(CORE_COLUMNS));
      } else {
        throw err;
      }
    }

    const coins = Array.isArray(json.data) ? json.data.map((row) => mapRow(row, usedCols)) : [];
    if (coins.length > 0 && safePage === 1 && !search) {
      lastSuccessfulCoins = coins;
    }

    const result = {
      source: 'tradingview',
      totalCount: Number(json.totalCount) || coins.length,
      page: safePage,
      limit: safeLimit,
      coins,
      fetchedAt: Date.now(),
      warning: null,
    };
    cache.set(cacheKey, { at: Date.now(), data: result });
    return result;
  } catch (tvErr) {
    console.warn('[TradingView] Live scan failed:', tvErr.message);
    try {
      const fallback = await fetchBinanceFallback(safeLimit, search);
      cache.set(cacheKey, { at: Date.now(), data: { ...fallback, page: safePage, limit: safeLimit } });
      return { ...fallback, page: safePage, limit: safeLimit };
    } catch (bErr) {
      console.warn('[Binance Fallback] Failed:', bErr.message);
      const offline = buildOfflineFallback(search, safePage, safeLimit);
      return { ...offline, page: safePage, limit: safeLimit };
    }
  }
}

export async function fetchSpecificTickers(tickers = []) {
  const unique = [...new Set(tickers.filter(Boolean))];
  if (unique.length === 0) return new Map();

  const map = new Map();
  try {
    let usedCols = FULL_COLUMNS;
    let json;
    const makePayload = (cols) => ({
      symbols: { tickers: unique },
      columns: cols,
      range: [0, unique.length + 5],
    });
    try {
      json = await postTradingView(makePayload(FULL_COLUMNS));
    } catch (err) {
      if (err.status === 400) {
        usedCols = CORE_COLUMNS;
        json = await postTradingView(makePayload(CORE_COLUMNS));
      } else {
        throw err;
      }
    }
    for (const row of json.data || []) {
      const coin = mapRow(row, usedCols);
      map.set(coin.ticker, coin);
    }
    return map;
  } catch (err) {
    console.warn('[TradingView] fetchSpecificTickers failed:', err.message);
    return map;
  }
}
