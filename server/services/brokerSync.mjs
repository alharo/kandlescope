const ALPACA_PAPER_BASE = 'https://paper-api.alpaca.markets/v2';
const BINANCE_TESTNET_BASE = 'https://testnet.binance.vision/api/v3';

function extractBaseSymbol(ticker) {
  const sym = String(ticker || '').includes(':') ? String(ticker).split(':')[1] : String(ticker || '');
  return sym.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USDC|USD|BUSD)$/i, '');
}

function toAlpacaCryptoSymbol(ticker) {
  const base = extractBaseSymbol(ticker);
  return base ? `${base}/USD` : 'BTC/USD';
}

function toBinanceUsdtSymbol(ticker) {
  const base = extractBaseSymbol(ticker);
  return base ? `${base}USDT` : 'BTCUSDT';
}

async function signBinanceQuery(params, secret) {
  const qs = new URLSearchParams(params).toString();
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(qs));
  const sig = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${qs}&signature=${sig}`;
}

export async function testBrokerConnection(broker) {
  if (!broker || broker.provider === 'none') {
    return { ok: false, error: 'Select a broker provider first.' };
  }
  if (!broker.apiKey || !broker.apiSecret) {
    return { ok: false, error: 'API Key and API Secret are required.' };
  }

  try {
    if (broker.provider === 'alpaca_paper') {
      const res = await fetch(`${ALPACA_PAPER_BASE}/account`, {
        headers: {
          'APCA-API-KEY-ID': broker.apiKey,
          'APCA-API-SECRET-KEY': broker.apiSecret,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.message || `Alpaca HTTP ${res.status}` };
      }
      return {
        ok: true,
        accountSummary: {
          provider: 'alpaca_paper',
          accountNumber: data.account_number || 'PAPER',
          status: data.status || 'ACTIVE',
          equity: Number(data.equity) || 0,
          cash: Number(data.cash) || 0,
          buyingPower: Number(data.buying_power) || 0,
          currency: data.currency || 'USD',
        },
      };
    }

    if (broker.provider === 'binance_testnet') {
      const query = await signBinanceQuery({ timestamp: String(Date.now()) }, broker.apiSecret);
      const res = await fetch(`${BINANCE_TESTNET_BASE}/account?${query}`, {
        headers: { 'X-MBX-APIKEY': broker.apiKey },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.msg || `Binance Testnet HTTP ${res.status}` };
      }
      const usdtBal = (data.balances || []).find((b) => b.asset === 'USDT');
      const btcBal = (data.balances || []).find((b) => b.asset === 'BTC');
      return {
        ok: true,
        accountSummary: {
          provider: 'binance_testnet',
          accountNumber: 'TESTNET',
          status: data.canTrade ? 'ACTIVE' : 'RESTRICTED',
          equity: Number(usdtBal?.free || 0),
          cash: Number(usdtBal?.free || 0),
          buyingPower: Number(usdtBal?.free || 0),
          btcFree: Number(btcBal?.free || 0),
          currency: 'USDT',
        },
      };
    }

    return { ok: false, error: `Unsupported broker: ${broker.provider}` };
  } catch (err) {
    return { ok: false, error: `Connection failed: ${err.message}` };
  }
}

export async function mirrorBrokerOrder(broker, { ticker, side, notionalUsd }) {
  if (!broker || !broker.connected || !broker.mirrorOrders || broker.provider === 'none') {
    return { skipped: true };
  }
  if (!broker.apiKey || !broker.apiSecret) {
    return { ok: false, error: 'Missing broker credentials.' };
  }

  const orderSide = side === 'SELL' || side === 'SHORT' ? 'sell' : 'buy';
  const safeNotional = Math.max(10, Math.min(25000, Math.round((Number(notionalUsd) || 100) * 100) / 100));

  try {
    if (broker.provider === 'alpaca_paper') {
      const symbol = toAlpacaCryptoSymbol(ticker);
      const res = await fetch(`${ALPACA_PAPER_BASE}/orders`, {
        method: 'POST',
        headers: {
          'APCA-API-KEY-ID': broker.apiKey,
          'APCA-API-SECRET-KEY': broker.apiSecret,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          symbol,
          notional: String(safeNotional),
          side: orderSide,
          type: 'market',
          time_in_force: 'gtc',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.message || `Alpaca order HTTP ${res.status}`, symbol };
      }
      return { ok: true, orderId: data.id, symbol, side: orderSide, notional: safeNotional, status: data.status };
    }

    if (broker.provider === 'binance_testnet') {
      const symbol = toBinanceUsdtSymbol(ticker);
      const query = await signBinanceQuery(
        {
          symbol,
          side: orderSide.toUpperCase(),
          type: 'MARKET',
          quoteOrderQty: String(safeNotional),
          timestamp: String(Date.now()),
        },
        broker.apiSecret
      );
      const res = await fetch(`${BINANCE_TESTNET_BASE}/order?${query}`, {
        method: 'POST',
        headers: { 'X-MBX-APIKEY': broker.apiKey },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.msg || `Binance Testnet HTTP ${res.status}`, symbol };
      }
      return { ok: true, orderId: data.orderId, symbol, side: orderSide, notional: safeNotional, status: data.status };
    }

    return { skipped: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
