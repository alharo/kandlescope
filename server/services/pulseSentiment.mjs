const CACHE_TTL_MS = 10 * 60 * 1000;
const sentimentCache = new Map();

const BULLISH_TERMS = [
  'bullish', 'rally', 'surge', 'soar', 'breakout', 'all-time high', 'ath', 'gain', 'gains',
  'pump', 'rebound', 'recovery', 'etf inflow', 'inflows', 'adoption', 'partnership', 'upgrade',
  'institutional', 'accumulate', 'accumulation', 'outperform', 'record high', 'growth', 'buy',
  'optimism', 'positive', 'green', 'momentum', 'launch', 'approved', 'approval',
  // Indonesian crypto terms
  'naik', 'melonjak', 'menguat', 'rebound', 'positif', 'adopsi', 'rekor',
];

const BEARISH_TERMS = [
  'bearish', 'crash', 'plunge', 'dump', 'selloff', 'sell-off', 'drop', 'drops', 'slump',
  'liquidation', 'liquidated', 'hack', 'hacked', 'exploit', 'scam', 'rug', 'fraud',
  'lawsuit', 'sec', 'ban', 'banned', 'outflow', 'outflows', 'fear', 'panic', 'warning',
  'decline', 'tumble', 'collapse', 'bankruptcy', 'insolvent', 'downgrade', 'negative', 'red',
  // Indonesian crypto terms
  'anjlok', 'turun', 'melemah', 'ambles', 'negatif', 'peretasan', 'penipuan',
];

export function extractBaseSymbol(raw) {
  let s = String(raw || '').trim().toUpperCase();
  if (s.includes(':')) s = s.split(':').pop() || s;
  if (s.includes('/')) s = s.split('/')[0] || s;
  s = s.replace(/(USDT|USDC|BUSD|FDUSD|USD|PERP|\.P)$/i, '');
  s = s.replace(/[^A-Z0-9]/g, '');
  return s.slice(0, 12) || 'BTC';
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, '')
    .trim();
}

function parseRssItems(xml, defaultSource) {
  const items = [];
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null) {
    const block = match[1];
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(block);
    const linkMatch = /<link[^>]*>([\s\S]*?)<\/link>/i.exec(block);
    const pubMatch = /<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block);
    const sourceMatch = /<source[^>]*>([\s\S]*?)<\/source>/i.exec(block);
    const title = decodeXmlEntities(titleMatch?.[1] || '');
    const link = decodeXmlEntities(linkMatch?.[1] || '');
    const source = decodeXmlEntities(sourceMatch?.[1] || '') || defaultSource;
    const publishedAt = pubMatch?.[1] ? Date.parse(decodeXmlEntities(pubMatch[1])) || null : null;
    if (title) {
      items.push({ title, link, source, publishedAt });
    }
    if (items.length >= 16) break;
  }
  return items;
}

function scoreHeadline(text) {
  const lower = text.toLowerCase();
  let bull = 0;
  let bear = 0;
  for (const term of BULLISH_TERMS) {
    if (lower.includes(term)) bull += 1;
  }
  for (const term of BEARISH_TERMS) {
    if (lower.includes(term)) bear += 1;
  }
  if (bull === 0 && bear === 0) return { score: 0, sentiment: 'NEUTRAL' };
  const raw = Math.round(((bull - bear) / (bull + bear)) * 100);
  const sentiment = raw >= 20 ? 'BULLISH' : raw <= -20 ? 'BEARISH' : 'NEUTRAL';
  return { score: raw, sentiment };
}

async function fetchRss(url, defaultSource) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'KandleScope-PulseSentiment/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssItems(xml, defaultSource);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export function checkPulseSentimentAccess(walletState) {
  if (walletState?.gateMode === 'off' || walletState?.entitlements?.pulseScopeSentimentEnabled) {
    return { ok: true };
  }
  const quantMin = walletState?.quantMin ?? 50000;
  const symbol = walletState?.tokenSymbol || 'KANDLE';
  return {
    ok: false,
    status: 403,
    code: 'TOKEN_GATE_REQUIRED',
    requiredTier: 'quant',
    error: `PulseScope Live Sentiment requires QUANT tier (hold >= ${quantMin.toLocaleString('en-US')} $${symbol}).`,
  };
}

export async function fetchPulseSentiment(rawSymbol) {
  const symbol = extractBaseSymbol(rawSymbol);
  const cached = sentimentCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { ...cached, cached: true };
  }

  const query = `${symbol} crypto`;
  const googleUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const bingUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;

  const [googleItems, bingItems] = await Promise.all([
    fetchRss(googleUrl, 'Google News'),
    fetchRss(bingUrl, 'Bing News'),
  ]);

  const seen = new Set();
  const merged = [];
  for (const item of [...googleItems, ...bingItems]) {
    const key = item.title.toLowerCase().slice(0, 64);
    if (seen.has(key)) continue;
    seen.add(key);
    const scored = scoreHeadline(item.title);
    merged.push({ ...item, ...scored });
    if (merged.length >= 14) break;
  }

  let bullish = 0;
  let neutral = 0;
  let bearish = 0;
  let scoreSum = 0;
  for (const h of merged) {
    if (h.sentiment === 'BULLISH') bullish += 1;
    else if (h.sentiment === 'BEARISH') bearish += 1;
    else neutral += 1;
    scoreSum += h.score;
  }

  const total = merged.length;
  const score = total > 0 ? Math.round(scoreSum / total) : 0;
  const label = score >= 15 ? 'BULLISH' : score <= -15 ? 'BEARISH' : 'NEUTRAL';

  const result = {
    ok: true,
    engine: 'PulseScope Multi-Source RSS',
    symbol,
    query,
    score,
    label,
    counts: { bullish, neutral, bearish, total },
    headlines: merged.slice(0, 6),
    fetchedAt: Date.now(),
    cached: false,
  };

  sentimentCache.set(symbol, result);
  return result;
}
