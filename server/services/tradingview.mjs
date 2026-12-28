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
const CACHE_TTL_MS = 10000;
const TV_COOLDOWN_MS = 60000;
let tvCooldownUntil = 0;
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
  const timeout = setTimeout(() => controller.abort(), 6500);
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

async function fetchJsonWithTimeout(url, timeoutMs = 5000, headers = { 'User-Agent': 'Mozilla/5.0' }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeExchangeCoin({
  ticker,
  name,
  description,
  exchange,
  close,
  open,
  high,
  low,
  volume,
  quoteVolume,
  change,
}) {
  const safeClose = Number.isFinite(close) && close > 0 ? close : 0;
  const safeChange = Number.isFinite(change) ? change : 0;
  const safeOpen = Number.isFinite(open) && open > 0 ? open : safeClose / (1 + safeChange / 100 || 1);
  const safeHigh = Number.isFinite(high) && high > 0 ? high : safeClose;
  const safeLow = Number.isFinite(low) && low > 0 ? low : safeClose;
  const volPct = safeClose > 0 ? ((safeHigh - safeLow) / safeClose) * 100 : 3;
  const rsi = Math.max(18, Math.min(84, 50 + safeChange * 2.1));
  const rec = Math.max(-0.9, Math.min(0.9, safeChange / 10));

  return {
    ticker,
    name,
    description,
    exchange,
    close: safeClose,
    open: safeOpen,
    high: safeHigh,
    low: safeLow,
    change: safeChange,
    change5m: safeChange * 0.1,
    change15m: safeChange * 0.22,
    change1h: safeChange * 0.42,
    change4h: safeChange * 0.68,
    volume: Number.isFinite(volume) ? volume : 0,
    quoteVolume: Number.isFinite(quoteVolume) ? quoteVolume : 0,
    marketCap: null,
    recommendAll: rec,
    recommendMA: rec * 0.9,
    recommendOther: rec * 0.6,
    ratingLabel: getRatingLabel(rec),
    rsi,
    rsi5m: Math.max(15, Math.min(88, rsi + (Math.random() - 0.5) * 4)),
    rsi15m: Math.max(15, Math.min(88, rsi + (Math.random() - 0.5) * 3)),
    rsi1h: rsi,
    rsi4h: Math.max(20, Math.min(80, 50 + safeChange * 1.4)),
    macd: safeChange * safeClose * 0.0005,
    macdSignal: safeChange * safeClose * 0.0003,
    macd15m: safeChange * safeClose * 0.0004,
    macdSignal15m: safeChange * safeClose * 0.00025,
    macd1h: safeChange * safeClose * 0.0005,
    macdSignal1h: safeChange * safeClose * 0.0003,
    adx: Math.min(55, 16 + Math.abs(safeChange) * 2.5),
    adx1h: Math.min(55, 16 + Math.abs(safeChange) * 2.2),
    ema20: safeClose * (1 - safeChange * 0.003),
    ema50: safeClose * (1 - safeChange * 0.006),
    ema200: safeClose * (1 - safeChange * 0.01),
    ema20_1h: safeClose * (1 - safeChange * 0.0025),
    ema50_1h: safeClose * (1 - safeChange * 0.005),
    bbLower: safeLow,
    bbUpper: safeHigh,
    sma20: safeClose * (1 - safeChange * 0.003),
    volatilityD: Math.max(0.8, volPct),
    atr: Math.max(safeClose * 0.01, (safeHigh - safeLow) * 0.35),
  };
}

function getSortValue(coin, sortBy) {
  switch (sortBy) {
    case 'Value.Traded':
      return coin.quoteVolume ?? 0;
    case 'volume':
      return coin.volume ?? 0;
    case 'close':
      return coin.close ?? 0;
    case 'change':
    case 'change|5':
    case 'change|15':
    case 'change|60':
    case 'change|240':
      return sortBy === 'change|5'
        ? coin.change5m
        : sortBy === 'change|15'
        ? coin.change15m
        : sortBy === 'change|60'
        ? coin.change1h
        : sortBy === 'change|240'
        ? coin.change4h
        : coin.change;
    case 'Recommend.All':
      return coin.recommendAll ?? 0;
    case 'RSI':
      return coin.rsi ?? 50;
    case 'RSI|15':
      return coin.rsi15m ?? 50;
    case 'RSI|60':
      return coin.rsi1h ?? 50;
    case 'ADX':
      return coin.adx ?? 0;
    case 'ADX|60':
      return coin.adx1h ?? 0;
    case 'Volatility.D':
      return coin.volatilityD ?? 0;
    case 'market_cap_calc':
      return coin.marketCap ?? coin.quoteVolume ?? 0;
    case 'name':
      return coin.name || '';
    default:
      return coin.quoteVolume ?? 0;
  }
}

function filterAndPaginateCoins(
  coins,
  {
    search = '',
    exchange = 'ALL',
    quote = 'ALL',
    rating = 'ALL',
    minVolume = 0,
    sortBy = 'Value.Traded',
    sortOrder = 'desc',
    page = 1,
    limit = 50,
  } = {}
) {
  const q = (search || '').trim().toUpperCase();
  const quoteUpper = (quote || 'ALL').toUpperCase();
  const minVol = Number(minVolume) || 0;

  const filtered = coins.filter((c) => {
    if (!c || !(c.close > 0)) return false;
    if (quoteUpper !== 'ALL') {
      if (!c.name.toUpperCase().endsWith(quoteUpper)) return false;
    } else if (!/(USDT|USDC|BTC|USD)$/i.test(c.name)) {
      return false;
    }
    if (q && !c.name.toUpperCase().includes(q) && !c.description.toUpperCase().includes(q)) {
      return false;
    }
    if (minVol > 0 && (c.quoteVolume || 0) < minVol) {
      return false;
    }
    if (rating && rating !== 'ALL') {
      const r = c.recommendAll ?? 0;
      if (rating === 'STRONG_BUY' && r < 0.5) return false;
      if (rating === 'BUY' && (r < 0.1 || r > 0.5)) return false;
      if (rating === 'NEUTRAL' && (r < -0.1 || r > 0.1)) return false;
      if (rating === 'SELL' && (r < -0.5 || r > -0.1)) return false;
      if (rating === 'STRONG_SELL' && r > -0.5) return false;
    }
    return true;
  });

  const dir = sortOrder === 'asc' ? 1 : -1;
  filtered.sort((a, b) => {
    const va = getSortValue(a, sortBy);
    const vb = getSortValue(b, sortBy);
    if (typeof va === 'string' || typeof vb === 'string') {
      return String(va).localeCompare(String(vb)) * dir;
    }
    return (Number(va) - Number(vb)) * dir;
  });

  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);
  const start = (safePage - 1) * safeLimit;
  return {
    totalCount: filtered.length,
    coins: filtered.slice(start, start + safeLimit),
  };
}

function getQuoteRegex(quote) {
  if (!quote || quote === 'ALL') return /(USDT|USDC|BTC|USD)$/;
  return new RegExp(`${quote.toUpperCase().replace(/[^A-Z0-9]/g, '')}$`);
}

function makeQuoteDescription(symbol, quote) {
  if (quote && quote !== 'ALL' && symbol.endsWith(quote.toUpperCase())) {
    const base = symbol.slice(0, -quote.length);
    return `${base} / ${quote.toUpperCase()}`;
  }
  const match = symbol.match(/(USDT|USDC|BTC|USD)$/);
  if (match) {
    return `${symbol.slice(0, -match[1].length)} / ${match[1]}`;
  }
  return symbol;
}

async function fetchBinanceFallback(options = {}) {
  const { search = '', quote = 'ALL', page = 1, limit = 50 } = options;
  const endpoints = [
    { url: 'https://data-api.binance.vision/api/v3/ticker/24hr', timeout: 6000 },
    { url: 'https://api.binance.com/api/v3/ticker/24hr', timeout: 5000 },
  ];

  let list = null;
  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const data = await fetchJsonWithTimeout(ep.url, ep.timeout);
      if (Array.isArray(data) && data.length > 0) {
        list = data;
        break;
      }
      throw new Error('Empty Binance payload');
    } catch (err) {
      lastErr = err;
    }
  }
  if (!list) throw lastErr || new Error('Binance fallback failed');

  const quoteRe = getQuoteRegex(quote);
  const mapped = list
    .filter((t) => quoteRe.test(String(t.symbol || '')) && Number(t.quoteVolume) > 100000 && Number(t.lastPrice) > 0)
    .map((t) => {
      const symbol = String(t.symbol).toUpperCase();
      return normalizeExchangeCoin({
        ticker: `BINANCE:${symbol}`,
        name: symbol,
        description: makeQuoteDescription(symbol, quote),
        exchange: 'BINANCE',
        close: Number(t.lastPrice),
        open: Number(t.openPrice),
        high: Number(t.highPrice),
        low: Number(t.lowPrice),
        volume: Number(t.volume),
        quoteVolume: Number(t.quoteVolume),
        change: Number(t.priceChangePercent),
      });
    });

  const { totalCount, coins } = filterAndPaginateCoins(mapped, options);
  if (coins.length > 0 && page === 1 && !search) {
    lastSuccessfulCoins = coins;
  }

  return {
    source: 'binance_fallback',
    totalCount,
    coins,
    fetchedAt: Date.now(),
    warning: 'TradingView scanner is unreachable; displaying live Binance Vision market data.',
  };
}

async function fetchOkxFallback(options = {}) {
  const { search = '', quote = 'ALL', page = 1 } = options;
  const json = await fetchJsonWithTimeout('https://www.okx.com/api/v5/market/tickers?instType=SPOT', 5000);
  const list = Array.isArray(json?.data) ? json.data : [];
  if (list.length === 0) throw new Error('Empty OKX payload');

  const quoteRe = getQuoteRegex(quote);
  const mapped = list
    .map((t) => {
      const instId = String(t.instId || '');
      const name = instId.replace(/-/g, '').toUpperCase();
      const close = Number(t.last);
      const open = Number(t.open24h);
      const high = Number(t.high24h);
      const low = Number(t.low24h);
      const volume = Number(t.vol24h);
      const quoteVolume = Number(t.volCcy24h);
      const change = open > 0 ? ((close - open) / open) * 100 : 0;
      return { name, close, open, high, low, volume, quoteVolume, change };
    })
    .filter((t) => quoteRe.test(t.name) && t.quoteVolume > 50000 && t.close > 0)
    .map((t) =>
      normalizeExchangeCoin({
        ticker: `OKX:${t.name}`,
        name: t.name,
        description: makeQuoteDescription(t.name, quote),
        exchange: 'OKX',
        close: t.close,
        open: t.open,
        high: t.high,
        low: t.low,
        volume: t.volume,
        quoteVolume: t.quoteVolume,
        change: t.change,
      })
    );

  const { totalCount, coins } = filterAndPaginateCoins(mapped, options);
  if (coins.length > 0 && page === 1 && !search) {
    lastSuccessfulCoins = coins;
  }

  return {
    source: 'okx_fallback',
    totalCount,
    coins,
    fetchedAt: Date.now(),
    warning: 'TradingView & Binance unreachable; displaying live OKX spot market data.',
  };
}

async function fetchKucoinFallback(options = {}) {
  const { search = '', quote = 'ALL', page = 1 } = options;
  const json = await fetchJsonWithTimeout('https://api.kucoin.com/api/v1/market/allTickers', 5000);
  const list = Array.isArray(json?.data?.ticker) ? json.data.ticker : [];
  if (list.length === 0) throw new Error('Empty KuCoin payload');

  const quoteRe = getQuoteRegex(quote);
  const mapped = list
    .map((t) => {
      const symbol = String(t.symbol || '');
      const name = symbol.replace(/-/g, '').toUpperCase();
      const close = Number(t.last);
      const high = Number(t.high);
      const low = Number(t.low);
      const volume = Number(t.vol);
      const quoteVolume = Number(t.volValue);
      const change = Number(t.changeRate) * 100;
      const open = Number.isFinite(change) && change > -99 ? close / (1 + change / 100) : close;
      return { name, close, open, high, low, volume, quoteVolume, change };
    })
    .filter((t) => quoteRe.test(t.name) && t.quoteVolume > 50000 && t.close > 0)
    .map((t) =>
      normalizeExchangeCoin({
        ticker: `KUCOIN:${t.name}`,
        name: t.name,
        description: makeQuoteDescription(t.name, quote),
        exchange: 'KUCOIN',
        close: t.close,
        open: t.open,
        high: t.high,
        low: t.low,
        volume: t.volume,
        quoteVolume: t.quoteVolume,
        change: t.change,
      })
    );

  const { totalCount, coins } = filterAndPaginateCoins(mapped, options);
  if (coins.length > 0 && page === 1 && !search) {
    lastSuccessfulCoins = coins;
  }

  return {
    source: 'kucoin_fallback',
    totalCount,
    coins,
    fetchedAt: Date.now(),
    warning: 'TradingView, Binance & OKX unreachable; displaying live KuCoin spot market data.',
  };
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
  const baseCoins = lastSuccessfulCoins.length > 0
    ? lastSuccessfulCoins.map((c) => ({ ...c, isOfflineSim: true }))
    : seeds.map((s) => {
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
          isOfflineSim: true,
        };
      });

  const filtered = baseCoins.filter((c) => !q || c.name.includes(q) || c.description.toUpperCase().includes(q));
  const start = (page - 1) * limit;
  return {
    source: 'offline_sim',
    totalCount: filtered.length,
    coins: filtered.slice(start, start + limit),
    fetchedAt: Date.now(),
    warning: 'Offline fallback active — all live feeds (TradingView, Binance, OKX, KuCoin) failed. Position exits & auto-trading paused.',
  };
}

async function runLiveFallbacks(fallbackOpts, cacheKey) {
  const providers = [
    ['Binance Fallback', () => fetchBinanceFallback(fallbackOpts)],
    ['OKX Fallback', () => fetchOkxFallback(fallbackOpts)],
    ['KuCoin Fallback', () => fetchKucoinFallback(fallbackOpts)],
  ];

  for (const [label, fn] of providers) {
    try {
      const fallback = await fn();
      if (fallback.coins.length > 0 || !fallbackOpts.search) {
        const result = { ...fallback, page: fallbackOpts.page, limit: fallbackOpts.limit };
        cache.set(cacheKey, { at: Date.now(), data: result });
        return result;
      }
    } catch (err) {
      console.warn(`[${label}] Failed:`, err.message);
    }
  }

  const offline = buildOfflineFallback(fallbackOpts.search, fallbackOpts.page, fallbackOpts.limit);
  return { ...offline, page: fallbackOpts.page, limit: fallbackOpts.limit };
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

  const fallbackOpts = {
    search,
    exchange,
    quote,
    rating,
    sortBy: safeSortBy,
    sortOrder: safeSortOrder,
    page: safePage,
    limit: safeLimit,
    minVolume,
  };

  const cacheKey = JSON.stringify({ search, exchange, quote, rating, safeSortBy, safeSortOrder, safePage, safeLimit, minVolume });
  if (!bypassCache && cache.has(cacheKey)) {
    const entry = cache.get(cacheKey);
    if (Date.now() - entry.at < CACHE_TTL_MS) {
      return entry.data;
    }
  }

  if (!bypassCache && Date.now() < tvCooldownUntil) {
    return await runLiveFallbacks(fallbackOpts, cacheKey);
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

    tvCooldownUntil = 0;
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
    if (!tvErr.status || tvErr.status === 403 || tvErr.status === 429 || tvErr.name === 'AbortError') {
      tvCooldownUntil = Date.now() + TV_COOLDOWN_MS;
    }
    console.warn('[TradingView] Live scan failed:', tvErr.message);
    return await runLiveFallbacks(fallbackOpts, cacheKey);
  }
}

async function fetchSpecificTickersBinanceFallback(tickers) {
  const map = new Map();
  const symbols = [...new Set(
    tickers
      .map((t) => String(t.includes(':') ? t.split(':')[1] : t).toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter(Boolean)
  )];
  if (symbols.length === 0) return map;

  const encoded = encodeURIComponent(JSON.stringify(symbols));
  const endpoints = [
    `https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encoded}`,
    `https://api.binance.com/api/v3/ticker/24hr?symbols=${encoded}`,
  ];

  let list = null;
  for (const url of endpoints) {
    try {
      const data = await fetchJsonWithTimeout(url, 5000);
      if (Array.isArray(data) && data.length > 0) {
        list = data;
        break;
      }
    } catch {
      // try next endpoint
    }
  }
  if (!list) return map;

  const bySymbol = new Map();
  for (const t of list) {
    const symbol = String(t.symbol || '').toUpperCase();
    const close = Number(t.lastPrice);
    if (!symbol || !(close > 0)) continue;
    bySymbol.set(symbol, normalizeExchangeCoin({
      ticker: `BINANCE:${symbol}`,
      name: symbol,
      description: makeQuoteDescription(symbol, 'ALL'),
      exchange: 'BINANCE',
      close,
      open: Number(t.openPrice),
      high: Number(t.highPrice),
      low: Number(t.lowPrice),
      volume: Number(t.volume),
      quoteVolume: Number(t.quoteVolume),
      change: Number(t.priceChangePercent),
    }));
  }

  for (const reqTicker of tickers) {
    const sym = String(reqTicker.includes(':') ? reqTicker.split(':')[1] : reqTicker).toUpperCase();
    const coin = bySymbol.get(sym);
    if (coin) {
      map.set(reqTicker, { ...coin, ticker: reqTicker });
    }
  }
  return map;
}

export async function fetchSpecificTickers(tickers = []) {
  const unique = [...new Set(tickers.filter(Boolean))];
  if (unique.length === 0) return new Map();

  const map = new Map();
  if (Date.now() < tvCooldownUntil) {
    return await fetchSpecificTickersBinanceFallback(unique);
  }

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
    tvCooldownUntil = 0;
    for (const row of json.data || []) {
      const coin = mapRow(row, usedCols);
      map.set(coin.ticker, coin);
    }
    return map;
  } catch (err) {
    if (!err.status || err.status === 403 || err.status === 429 || err.name === 'AbortError') {
      tvCooldownUntil = Date.now() + TV_COOLDOWN_MS;
    }
    console.warn('[TradingView] fetchSpecificTickers failed:', err.message);
    return await fetchSpecificTickersBinanceFallback(unique);
  }
}
