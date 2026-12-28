import http from 'node:http';
import { URL } from 'node:url';
import { scanTradingView } from './services/tradingview.mjs';
import { evaluateCoin } from './engine/tradingAgents.mjs';
import { paperTrader } from './engine/paperTrader.mjs';
import { connectionsStore } from './services/connections.mjs';
import { testBrokerConnection } from './services/brokerSync.mjs';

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
          st.activeStrategy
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
      return sendJson(res, 200, paperTrader.getPublicState());
    }

    if (pathname === '/api/tick' && req.method === 'POST') {
      const state = await paperTrader.runTick(true);
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/paper/order' && req.method === 'POST') {
      const body = await readBody(req);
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
      const state = paperTrader.updateConfig(body);
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/paper/reset' && req.method === 'POST') {
      const state = paperTrader.reset();
      return sendJson(res, 200, { ok: true, state });
    }

    if (pathname === '/api/learn/apply' && req.method === 'POST') {
      const result = paperTrader.triggerLearn('manual');
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (pathname === '/api/learn/simulate' && req.method === 'POST') {
      const body = await readBody(req);
      const rounds = Math.max(6, Math.min(36, Number(body.rounds || 18)));
      const result = await paperTrader.runWalkForwardSimulation(rounds);
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    // === Account & Google Sign-In ===
    if (pathname === '/api/connections' && req.method === 'GET') {
      return sendJson(res, 200, connectionsStore.getPublic());
    }

    if (pathname === '/api/auth/google-config' && req.method === 'POST') {
      const body = await readBody(req);
      const connections = connectionsStore.setGoogleClientId(body.googleClientId || '');
      return sendJson(res, 200, { ok: true, connections });
    }

    if (pathname === '/api/auth/google' && req.method === 'POST') {
      const body = await readBody(req);
      const result = await connectionsStore.verifyGoogleIdToken(body.credential);
      if (!result.ok) return sendJson(res, 401, result);
      const state = paperTrader.switchUserScope(result.user.id);
      return sendJson(res, 200, { ok: true, user: result.user, connections: result.connections, state });
    }

    if (pathname === '/api/auth/local' && req.method === 'POST') {
      const body = await readBody(req);
      const result = connectionsStore.signInLocalProfile(body);
      if (!result.ok) return sendJson(res, 400, result);
      const state = paperTrader.switchUserScope(result.user.id);
      return sendJson(res, 200, { ok: true, user: result.user, connections: result.connections, state });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const connections = connectionsStore.signOut();
      const state = paperTrader.switchUserScope(null);
      return sendJson(res, 200, { ok: true, connections, state });
    }

    // === Official Broker Paper Sync (Alpaca Paper / Binance Testnet) ===
    if (pathname === '/api/broker/config' && req.method === 'POST') {
      const body = await readBody(req);
      let connections = connectionsStore.updateBrokerConfig(body);
      let testResult = null;
      let state = null;
      if (body.testAfterSave && connectionsStore.getRawBroker().provider !== 'none') {
        testResult = await testBrokerConnection(connectionsStore.getRawBroker());
        connections = connectionsStore.setBrokerStatus({
          connected: testResult.ok,
          accountSummary: testResult.ok ? testResult.accountSummary : null,
          lastError: testResult.ok ? null : testResult.error,
        });
        if (testResult.ok && testResult.accountSummary?.equity > 0) {
          const shouldSync =
            body.syncBalance === true ||
            (paperTrader.state.openPositions.length === 0 && paperTrader.state.closedTrades.length === 0);
          if (shouldSync) {
            state = paperTrader.syncBalanceFromBroker(testResult.accountSummary);
          }
        }
      }
      return sendJson(res, 200, {
        ok: testResult ? testResult.ok : true,
        error: testResult && !testResult.ok ? testResult.error : null,
        connections,
        state: state || paperTrader.getPublicState(),
      });
    }

    if (pathname === '/api/broker/test' && req.method === 'POST') {
      const testResult = await testBrokerConnection(connectionsStore.getRawBroker());
      const connections = connectionsStore.setBrokerStatus({
        connected: testResult.ok,
        accountSummary: testResult.ok ? testResult.accountSummary : null,
        lastError: testResult.ok ? null : testResult.error,
      });
      let state = null;
      if (testResult.ok && testResult.accountSummary?.equity > 0 && paperTrader.state.openPositions.length === 0 && paperTrader.state.closedTrades.length === 0) {
        state = paperTrader.syncBalanceFromBroker(testResult.accountSummary);
      }
      return sendJson(res, testResult.ok ? 200 : 400, {
        ...testResult,
        connections,
        state: state || paperTrader.getPublicState(),
      });
    }

    if (pathname === '/api/broker/sync-balance' && req.method === 'POST') {
      const testResult = await testBrokerConnection(connectionsStore.getRawBroker());
      const connections = connectionsStore.setBrokerStatus({
        connected: testResult.ok,
        accountSummary: testResult.ok ? testResult.accountSummary : null,
        lastError: testResult.ok ? null : testResult.error,
      });
      if (!testResult.ok) {
        return sendJson(res, 400, { ok: false, error: testResult.error, connections });
      }
      const state = paperTrader.syncBalanceFromBroker(testResult.accountSummary);
      return sendJson(res, 200, { ok: true, accountSummary: testResult.accountSummary, connections, state });
    }

    // === TradingView Alert Webhook Bridge ===
    if (pathname === '/api/webhook/regenerate' && req.method === 'POST') {
      const connections = connectionsStore.regenerateWebhookToken();
      return sendJson(res, 200, { ok: true, connections });
    }

    if (pathname === '/api/webhook/tradingview' && req.method === 'POST') {
      const body = await readBody(req);
      const token = url.searchParams.get('token') || body.token || '';
      const expected = connectionsStore.data.webhook.token;
      if (!token || token !== expected) {
        return sendJson(res, 401, { ok: false, error: 'Invalid TradingView webhook token.' });
      }
      connectionsStore.recordWebhookHit();
      const result = await paperTrader.handleTradingViewWebhook(body);
      return sendJson(res, result.ok ? 200 : 400, {
        ...result,
        connections: connectionsStore.getPublic(),
        state: paperTrader.getPublicState(),
      });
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
