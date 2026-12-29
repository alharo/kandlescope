import http from 'node:http';
import { URL } from 'node:url';
import { scanTradingView } from './services/tradingview.mjs';
import { evaluateCoin } from './engine/tradingAgents.mjs';
import { paperTrader } from './engine/paperTrader.mjs';
import { authStore } from './services/auth.mjs';
import { walletStore } from './services/walletStore.mjs';
import { checkLearnApplyAccess, checkStrategyAccess, checkWalkForwardAccess, enforceStrategyAccess } from './services/walletGate.mjs';
import { alertStore } from './services/alertStore.mjs';
import { checkQuantAlertAccess } from './services/alertWebhook.mjs';
import { checkPulseSentimentAccess, fetchPulseSentiment } from './services/pulseSentiment.mjs';

const PORT = Number(process.env.PORT || 3001);

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, uptime: process.uptime(), ts: Date.now() });
    }

    if (pathname === '/api/screener' && req.method === 'GET') {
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

      const wallet = await walletStore.getStatus(false);
      if (enforceStrategyAccess(paperTrader.state, wallet)) {
        paperTrader.saveState();
      }
      const st = paperTrader.state;
      const portfolioCtx = {
        equity: st.equity,
        cash: st.cash,
        openCount: st.openPositions.length,
        openTickers: st.openPositions.map((p) => p.ticker),
      };

      const enriched = scanRes.coins.map((coin) => {
        const evaluation = evaluateCoin(
          coin,
          st.activeParams,
          st.strategyWeights,
          portfolioCtx,
          st.activeStrategy,
          { tradeDirection: st.tradeDirection || 'BOTH' }
        );
        return {
          ...coin,
          agent: evaluation,
        };
      });

      return sendJson(res, 200, {
        ...scanRes,
        coins: enriched,
      });
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      const wallet = await walletStore.getStatus(false);
      if (enforceStrategyAccess(paperTrader.state, wallet)) {
        paperTrader.saveState();
      }
      return sendJson(res, 200, paperTrader.getPublicState());
    }

    if (pathname === '/api/tick' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      if (enforceStrategyAccess(paperTrader.state, wallet)) {
        paperTrader.saveState();
      }
      const state = await paperTrader.runTick(true);
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/paper/order' && req.method === 'POST') {
      const body = await readBody(req);
      const wallet = await walletStore.getStatus(false);
      if (enforceStrategyAccess(paperTrader.state, wallet)) {
        paperTrader.saveState();
      }
      const result = await paperTrader.manualOrder(body);
      return sendJson(res, result.ok ? 200 : 400, { ...result, state: paperTrader.getPublicState() });
    }

    if (pathname === '/api/paper/close' && req.method === 'POST') {
      const body = await readBody(req);
      const result = paperTrader.closePosition(body.positionId, null, 'MANUAL_CLOSE');
      return sendJson(res, result.ok ? 200 : 400, { ...result, state: paperTrader.getPublicState() });
    }

    if (pathname === '/api/paper/tighten' && req.method === 'POST') {
      const body = await readBody(req);
      const result = paperTrader.tightenTrailingStop(body.positionId);
      return sendJson(res, result.ok ? 200 : 400, { ...result, state: paperTrader.getPublicState() });
    }

    if (pathname === '/api/paper/config' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.activeStrategy || body.autoLearn === true || body.strategyWeights) {
        const wallet = await walletStore.getStatus(false);
        if (body.activeStrategy) {
          const gate = checkStrategyAccess(body.activeStrategy, wallet);
          if (!gate.ok) {
            return sendJson(res, gate.status, { ...gate, wallet });
          }
        }
        if (body.autoLearn === true) {
          const gate = checkLearnApplyAccess(wallet);
          if (!gate.ok) {
            return sendJson(res, gate.status, { ...gate, wallet });
          }
        }
        if (body.strategyWeights) {
          const gate = checkStrategyAccess('adaptive_meta', wallet);
          if (!gate.ok) {
            return sendJson(res, gate.status, { ...gate, wallet });
          }
        }
      }
      const state = paperTrader.updateConfig(body);
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/paper/reset' && req.method === 'POST') {
      const state = paperTrader.reset();
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/learn/apply' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      const gate = checkLearnApplyAccess(wallet);
      if (!gate.ok) {
        return sendJson(res, gate.status, { ...gate, wallet });
      }
      const result = paperTrader.triggerLearn('manual');
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (pathname === '/api/learn/simulate' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      const gate = checkWalkForwardAccess(wallet);
      if (!gate.ok) {
        return sendJson(res, gate.status, { ...gate, wallet });
      }
      const body = await readBody(req);
      const rounds = Math.max(6, Math.min(36, Number(body.rounds || 18)));
      const result = await paperTrader.runWalkForwardSimulation(rounds);
      if (result.ok) {
        walletStore.incrementWalkForwardRunsToday();
      }
      const nextWallet = await walletStore.getStatus(false);
      return sendJson(res, result.ok ? 200 : 400, { ...result, wallet: nextWallet });
    }

    // === Wallet Connect & $KANDLE Token Gating ===
    if (pathname === '/api/wallet/status' && req.method === 'GET') {
      const forceRefresh = url.searchParams.get('refresh') === '1';
      const wallet = await walletStore.getStatus(forceRefresh);
      return sendJson(res, 200, wallet);
    }

    if (pathname === '/api/wallet/nonce' && req.method === 'POST') {
      const payload = walletStore.issueNonce();
      return sendJson(res, 200, { ok: true, ...payload });
    }

    if (pathname === '/api/wallet/verify' && req.method === 'POST') {
      const body = await readBody(req);
      let expectedDomain = req.headers.host || undefined;
      if (req.headers.origin) {
        try {
          expectedDomain = new URL(req.headers.origin).host;
        } catch {
          // keep host fallback
        }
      }
      const result = await walletStore.verify({ ...body, expectedDomain });
      return sendJson(res, result.ok ? 200 : result.status || 400, result);
    }

    if (pathname === '/api/wallet/disconnect' && req.method === 'POST') {
      const wallet = walletStore.disconnect();
      return sendJson(res, 200, { ok: true, wallet });
    }

    // === QUANT Signal Alert Webhooks ===
    if (pathname === '/api/alerts/config' && req.method === 'GET') {
      const wallet = await walletStore.getStatus(false);
      return sendJson(res, 200, alertStore.getPublic(wallet));
    }

    if (pathname === '/api/alerts/config' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      const gate = checkQuantAlertAccess(wallet);
      if (!gate.ok) {
        return sendJson(res, gate.status, { ...gate, wallet });
      }
      const body = await readBody(req);
      const result = alertStore.update(body, wallet);
      return sendJson(res, result.ok ? 200 : 400, { ...result, wallet });
    }

    if (pathname === '/api/alerts/test' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      const gate = checkQuantAlertAccess(wallet);
      if (!gate.ok) {
        return sendJson(res, gate.status, { ...gate, wallet });
      }
      const result = await alertStore.sendTest(wallet);
      return sendJson(res, result.ok ? 200 : 400, { ...result, wallet });
    }

    // === QUANT PulseScope Live Crypto Sentiment ===
    if (pathname === '/api/sentiment' && req.method === 'GET') {
      const wallet = await walletStore.getStatus(false);
      const gate = checkPulseSentimentAccess(wallet);
      if (!gate.ok) {
        return sendJson(res, gate.status, { ...gate, wallet });
      }
      const symbol = url.searchParams.get('symbol') || 'BTC';
      const data = await fetchPulseSentiment(symbol);
      return sendJson(res, 200, data);
    }

    // === Google Sign-In ===
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      return sendJson(res, 200, authStore.getPublic());
    }

    if (pathname === '/api/auth/google-config' && req.method === 'POST') {
      const body = await readBody(req);
      const result = authStore.setGoogleClientId(body.googleClientId || '');
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    if (pathname === '/api/auth/google' && req.method === 'POST') {
      const body = await readBody(req);
      const result = await authStore.verifyGoogleIdToken(body.credential);
      if (!result.ok) {
        const status = result.error?.includes('not configured') ? 400 : 401;
        return sendJson(res, status, result);
      }
      const state = paperTrader.switchUserScope(result.user.id);
      return sendJson(res, 200, { ok: true, user: result.user, auth: result.auth, state });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const auth = authStore.signOut();
      const state = paperTrader.switchUserScope(null);
      return sendJson(res, 200, { ok: true, auth, state });
    }

    // === Global Paper Trading Leaderboard (Local Dev) ===
    if (pathname === '/api/leaderboard' && req.method === 'GET') {
      const wallet = await walletStore.getStatus(false);
      const auth = authStore.getPublic();
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : 'local:default';
      const list = globalThis.__ksLeaderboard || [];
      const entries = list.map((e) => ({ ...e, isSelf: e.id === selfId }));
      return sendJson(res, 200, { ok: true, entries, totalCount: entries.length });
    }

    if (pathname === '/api/leaderboard/publish' && req.method === 'POST') {
      const body = await readBody(req);
      const wallet = await walletStore.getStatus(false);
      const auth = authStore.getPublic();
      const pub = paperTrader.getPublicState();
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : 'local:default';
      const cleanAlias = String(body.displayName || '').trim().slice(0, 24).replace(/[<>]/g, '');
      const fallbackName =
        auth?.activeUser?.name?.split(' ')[0] ||
        (wallet.connected && wallet.address ? `${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}` : 'Local Trader');
      const initial = pub.initialBalance || 100000;
      const returnPct = Number((((pub.equity - initial) / initial) * 100).toFixed(2));
      const entry = {
        id: selfId,
        displayName: cleanAlias || fallbackName,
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
      const prev = Array.isArray(globalThis.__ksLeaderboard) ? globalThis.__ksLeaderboard.filter((e) => e.id !== selfId) : [];
      prev.push(entry);
      prev.sort((a, b) => b.returnPct - a.returnPct || b.trades - a.trades || b.updatedAt - a.updatedAt);
      globalThis.__ksLeaderboard = prev.slice(0, 50);
      const entries = globalThis.__ksLeaderboard.map((e) => ({ ...e, isSelf: e.id === selfId }));
      return sendJson(res, 200, { ok: true, entry: { ...entry, isSelf: true }, entries });
    }

    if (pathname === '/api/leaderboard/remove' && req.method === 'POST') {
      const wallet = await walletStore.getStatus(false);
      const auth = authStore.getPublic();
      const selfId = wallet.connected && wallet.address
        ? `w:${wallet.address.toLowerCase()}`
        : auth?.activeUser?.id
        ? `u:${auth.activeUser.id}`
        : 'local:default';
      const prev = Array.isArray(globalThis.__ksLeaderboard) ? globalThis.__ksLeaderboard.filter((e) => e.id !== selfId) : [];
      globalThis.__ksLeaderboard = prev;
      return sendJson(res, 200, { ok: true, entries: prev });
    }

    return sendJson(res, 404, { ok: false, error: `Route not found: ${pathname}` });
  } catch (err) {
    console.error('[API Error]', pathname, err);
    return sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`[KandleScope Server] Running at http://localhost:${PORT}`);
  // Kick off an initial live tick shortly after startup
  setTimeout(() => {
    paperTrader.runTick(false).catch((err) => console.warn('[Initial Tick]', err.message));
  }, 500);
});
