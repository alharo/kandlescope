import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, Brain, Coins, FlaskConical, Play, Radar, Sparkles, Trophy, Wallet, X } from 'lucide-react';
import { HeaderBar } from './components/HeaderBar';
import { LiveAgentAnimation } from './components/LiveAgentAnimation';
import { LivePositionStage } from './components/LivePositionStage';
import { ScreenerQuery, ScreenerTable } from './components/ScreenerTable';
import { CoinDetailModal } from './components/CoinDetailModal';
import { GoogleAuthModal } from './components/GoogleAuthModal';
import { WalletModal } from './components/WalletModal';
import { SettingsModal } from './components/SettingsModal';
import { PaperPortfolio } from './components/PaperPortfolio';
import { LearningLab } from './components/LearningLab';
import { TokenTransparencyTab } from './components/TokenTransparencyTab';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { AuthState, PaperState, ScreenerCoin, ScreenerResponse, StrategyId, WalletState } from './types/trading';
import { fireSignalNotification, requestAlertPermission } from './utils/alerts';

type TabKey = 'screener' | 'portfolio' | 'learning' | 'leaderboard' | 'token';
type MobileView = 'live' | 'screener' | 'portfolio' | 'learning' | 'arena';

export default function App() {
  const [tab, setTab] = useState<TabKey>('screener');
  const [mobileView, setMobileView] = useState<MobileView>('live');
  const [mobileLivePane, setMobileLivePane] = useState<'pipeline' | 'positions'>('pipeline');
  const [state, setState] = useState<PaperState | null>(null);

  const navigateTab = useCallback((next: TabKey) => {
    setTab(next);
    setMobileView(next === 'token' || next === 'leaderboard' ? 'arena' : next);
  }, []);
  const [screener, setScreener] = useState<ScreenerResponse | null>(null);
  const [loadingScreener, setLoadingScreener] = useState(false);
  const [busyTick, setBusyTick] = useState(false);
  const [busyLearn, setBusyLearn] = useState(false);
  const [busySim, setBusySim] = useState(false);
  const [selectedCoin, setSelectedCoin] = useState<ScreenerCoin | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [walletHighlight, setWalletHighlight] = useState<string | null>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(() => localStorage.getItem('ks_alerts') === '1');
  const [quickStartDismissed, setQuickStartDismissed] = useState<boolean>(
    () => localStorage.getItem('ks_quickstart_dismissed') === '1'
  );
  const [lbAutoPublish, setLbAutoPublish] = useState<boolean>(
    () => localStorage.getItem('ks_lb_auto_publish') === '1'
  );
  const [lbAutoRefresh, setLbAutoRefresh] = useState<boolean>(
    () => localStorage.getItem('ks_lb_auto_refresh') !== '0'
  );
  const lastAlertedEventRef = useRef<string | null>(null);
  const lastAlertedSignalsRef = useRef<Set<string>>(new Set());
  const lastAutoPubSigRef = useRef<string>('');
  const lastAutoPubAtRef = useRef<number>(0);

  const [query, setQuery] = useState<ScreenerQuery>({
    search: '',
    exchange: 'ALL',
    quote: 'USDT',
    rating: 'ALL',
    sortBy: 'Value.Traded',
    sortOrder: 'desc',
    page: 1,
    limit: 50,
  });

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3400);
  }, []);

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const json = await res.json();
        setState(json);
      }
    } catch {
      // Backend may still be starting
    }
  }, []);

  const fetchScreener = useCallback(async (q: ScreenerQuery) => {
    setLoadingScreener(true);
    try {
      const params = new URLSearchParams({
        search: q.search,
        exchange: q.exchange,
        quote: q.quote,
        rating: q.rating,
        sortBy: q.sortBy,
        sortOrder: q.sortOrder,
        page: String(q.page),
        limit: String(q.limit),
      });
      const res = await fetch(`/api/screener?${params.toString()}`);
      if (res.ok) {
        const json: ScreenerResponse = await res.json();
        setScreener(json);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoadingScreener(false);
    }
  }, []);

  const fetchAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const json = await res.json();
        setAuth(json);
      }
    } catch {
      // Backend may still be starting
    }
  }, []);

  const fetchWallet = useCallback(async () => {
    try {
      const res = await fetch('/api/wallet/status');
      if (res.ok) {
        const json: WalletState = await res.json();
        setWallet(json);
      }
    } catch {
      // Backend may still be starting
    }
  }, []);

  const openWalletGate = useCallback((message?: string) => {
    setWalletHighlight(message || null);
    fetchWallet();
    setWalletOpen(true);
  }, [fetchWallet]);

  useEffect(() => {
    fetchState();
    fetchAuth();
    fetchWallet();
  }, [fetchState, fetchAuth, fetchWallet]);

  const pollIntervalMs = state?.tickIntervalMs ?? 8000;
  useEffect(() => {
    const id = setInterval(fetchState, pollIntervalMs);
    return () => clearInterval(id);
  }, [fetchState, pollIntervalMs]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchScreener(query);
    }, query.search ? 280 : 0);
    return () => clearTimeout(t);
  }, [query, fetchScreener]);

  useEffect(() => {
    if (tab !== 'screener') return;
    const id = setInterval(() => fetchScreener(query), 15000);
    return () => clearInterval(id);
  }, [tab, query, fetchScreener]);

  const updateConfig = async (patch: Record<string, unknown>): Promise<boolean> => {
    try {
      const res = await fetch('/api/paper/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (json.wallet) setWallet(json.wallet);
      if (res.ok) {
        setState(json.state);
        fetchScreener(query);
        return true;
      }
      if (res.status === 403 && json.code === 'TOKEN_GATE_REQUIRED') {
        notify(json.error || 'Connect wallet with $KANDLE to unlock this strategy.');
        openWalletGate(json.error);
        return false;
      }
      notify(json.error || 'Failed to update AI settings.');
      return false;
    } catch {
      notify('Failed to update AI settings.');
      return false;
    }
  };

  const handleSaveSettings = async (patch: Record<string, unknown>): Promise<boolean> => {
    const ok = await updateConfig(patch);
    if (ok) notify('Trading AI settings saved & applied.');
    return ok;
  };

  const handleManualTick = async () => {
    setBusyTick(true);
    try {
      const res = await fetch('/api/tick', { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        setState(json.state);
        fetchScreener(query);
        notify('Live scan complete & agent evaluations updated.');
      }
    } finally {
      setBusyTick(false);
    }
  };

  const handlePlaceOrder = async (coin: ScreenerCoin, side: 'LONG' | 'SHORT', allocationUsd = 5000) => {
    const res = await fetch('/api/paper/order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: coin.ticker, side, allocationUsd }),
    });
    const json = await res.json();
    if (json.state) setState(json.state);
    if (json.ok) notify(`Opened paper ${side} on ${coin.name}!`);
    else notify(json.error || 'Failed to place order.');
  };

  const handleClosePosition = async (positionId: string) => {
    const res = await fetch('/api/paper/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionId }),
    });
    const json = await res.json();
    if (json.state) setState(json.state);
    if (json.ok) notify(`Closed ${json.trade.name} (${json.trade.pnl >= 0 ? '+' : ''}$${json.trade.pnl}).`);
  };

  const handleTightenStop = async (positionId: string) => {
    const res = await fetch('/api/paper/tighten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionId }),
    });
    const json = await res.json();
    if (json.state) setState(json.state);
    if (json.ok) notify(`Tightened trailing stop for ${json.position.name}.`);
  };

  const handleLearnApply = async () => {
    setBusyLearn(true);
    try {
      const res = await fetch('/api/learn/apply', { method: 'POST' });
      const json = await res.json();
      if (json.wallet) setWallet(json.wallet);
      if (json.state) setState(json.state);
      if (res.status === 403 && json.code === 'TOKEN_GATE_REQUIRED') {
        notify(json.error || 'Analyze & Apply Best requires PRO or QUANT tier.');
        openWalletGate(json.error);
      } else if (json.record) {
        notify(`Applied Gen #${json.record.generation}! Best: ${json.record.bestStrategyName}`);
      }
    } finally {
      setBusyLearn(false);
    }
  };

  const handleSimulate = async () => {
    setBusySim(true);
    try {
      const res = await fetch('/api/learn/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rounds: 18 }),
      });
      const json = await res.json();
      if (json.wallet) setWallet(json.wallet);
      if (json.state) setState(json.state);
      if (res.status === 403 && json.code === 'TOKEN_GATE_REQUIRED') {
        notify(json.error || 'Daily Walk-Forward limit reached.');
        openWalletGate(json.error);
      } else if (json.ok) {
        notify(`Simulated ${json.count} trades → Gen #${json.generation.generation} (${json.generation.bestStrategyName} leads).`);
        navigateTab('learning');
      } else {
        notify(json.error || 'Simulation failed.');
      }
    } finally {
      setBusySim(false);
    }
  };

  const handleReset = async () => {
    const res = await fetch('/api/paper/reset', { method: 'POST' });
    if (res.ok) {
      const json = await res.json();
      setState(json.state);
      notify('Paper trading portfolio reset to $100,000 USDT.');
    }
  };

  const handleToggleAlerts = async () => {
    if (!alertsEnabled) {
      const granted = await requestAlertPermission();
      setAlertsEnabled(true);
      localStorage.setItem('ks_alerts', '1');
      notify(
        granted
          ? 'Live Signal Alerts ON — sound & browser notifications enabled.'
          : 'Live Signal Alerts ON — audio chime enabled (allow browser notifications for desktop popups).'
      );
    } else {
      setAlertsEnabled(false);
      localStorage.setItem('ks_alerts', '0');
      notify('Live Signal Alerts muted.');
    }
  };

  useEffect(() => {
    if (!alertsEnabled || !state) return;

    // 1. Alert on new trade execution / exit events
    const latestEv = state.eventLog?.[0];
    if (latestEv && latestEv.id !== lastAlertedEventRef.current) {
      const isInitial = lastAlertedEventRef.current === null;
      lastAlertedEventRef.current = latestEv.id;
      if (!isInitial && ['OPEN_LONG', 'OPEN_SHORT', 'TP_HIT', 'SL_HIT', 'TRAIL_ARMED'].includes(latestEv.type)) {
        const kind =
          latestEv.type === 'OPEN_LONG' || latestEv.type === 'TP_HIT'
            ? 'bull'
            : latestEv.type === 'OPEN_SHORT' || latestEv.type === 'SL_HIT'
            ? 'bear'
            : 'neutral';
        fireSignalNotification(`KandleScope · ${latestEv.type.replace('_', ' ')}`, latestEv.message, kind);
      }
    }

    // 2. Alert on newly approved AI signals in pipelineSnapshots
    const approvedNow = (state.pipelineSnapshots || []).filter((s) => s.approved);
    const seen = lastAlertedSignalsRef.current;
    if (seen.size === 0) {
      approvedNow.forEach((s) => seen.add(`${s.ticker}:${s.verdict}`));
      return;
    }
    for (const s of approvedNow) {
      const key = `${s.ticker}:${s.verdict}`;
      if (!seen.has(key)) {
        seen.add(key);
        fireSignalNotification(
          `AI Signal: ${s.name} ${s.verdict.replace('APPROVE_', '')}`,
          `Conviction ${s.conviction}% · Bull ${s.debate.bullScore} vs Bear ${s.debate.bearScore} · R:R ${s.trader.rrRatio}x`,
          s.verdict === 'APPROVE_LONG' ? 'bull' : 'bear'
        );
        break;
      }
    }
  }, [alertsEnabled, state]);

  // Auto-Publish / Update Leaderboard Score in background for PRO & QUANT users
  useEffect(() => {
    const isProOrQuant = wallet
      ? wallet.gateMode === 'off' || wallet.tier === 'pro' || wallet.tier === 'quant'
      : false;
    if (!isProOrQuant || !lbAutoPublish || !state) return;

    const equityBucket = Math.round(state.equity / 25);
    const sig = `${equityBucket}|${state.closedTrades.length}|${state.activeStrategy}|${state.generations?.[0]?.generation ?? 0}|${wallet?.tier || 'free'}`;
    if (sig === lastAutoPubSigRef.current) return;

    const now = Date.now();
    if (now - lastAutoPubAtRef.current < 60000) return;

    lastAutoPubSigRef.current = sig;
    lastAutoPubAtRef.current = now;
    const savedAlias = localStorage.getItem('ks_lb_alias') || '';
    fetch('/api/leaderboard/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: savedAlias }),
    }).catch(() => {
      // ignore transient background publish errors
    });
  }, [lbAutoPublish, state, wallet]);

  const dismissQuickStart = () => {
    setQuickStartDismissed(true);
    localStorage.setItem('ks_quickstart_dismissed', '1');
  };

  const handleQuickStartAutoTrade = async () => {
    dismissQuickStart();
    if (!state?.autoTrade) {
      await updateConfig({ autoTrade: true });
    }
    await handleManualTick();
  };

  const handleSelectTicker = async (ticker: string) => {
    const match = screener?.coins.find((c) => c.ticker === ticker);
    if (match) {
      setSelectedCoin(match);
      return;
    }
    // Lookup via screener search so Open Chart from Live Pipeline works for any pair
    const rawSym = ticker.includes(':') ? ticker.split(':')[1] : ticker;
    const baseSearch = rawSym.replace(/USDT$|USD$|BTC$/, '');
    try {
      const params = new URLSearchParams({ search: baseSearch, exchange: 'ALL', quote: 'ALL', limit: '20', page: '1' });
      const res = await fetch(`/api/screener?${params.toString()}`);
      if (res.ok) {
        const json: ScreenerResponse = await res.json();
        const found =
          json.coins.find((c) => c.ticker === ticker) ||
          json.coins.find((c) => c.name.toUpperCase() === rawSym.toUpperCase());
        if (found) {
          setSelectedCoin(found);
          return;
        }
      }
    } catch {
      // Fallback below
    }
    // Final fallback: build coin modal view from pipeline snapshot so Open Chart never silently fails
    const snap = state?.pipelineSnapshots?.find((s) => s.ticker === ticker);
    if (snap) {
      const [ex = 'BINANCE', nm = snap.name] = ticker.includes(':') ? ticker.split(':') : ['BINANCE', snap.name];
      setSelectedCoin({
        ticker,
        exchange: ex,
        name: nm,
        description: snap.name,
        close: snap.price,
        open: snap.price,
        high: snap.price,
        low: snap.price,
        change: snap.change ?? 0,
        change5m: 0,
        change15m: 0,
        change1h: 0,
        change4h: 0,
        volume: 0,
        quoteVolume: 0,
        marketCap: null,
        recommendAll: snap.recommendAll ?? 0,
        recommendMA: snap.recommendAll ?? 0,
        recommendOther: 0,
        ratingLabel: 'NEUTRAL',
        rsi: snap.rsi ?? 50,
        rsi5m: snap.rsi ?? 50,
        rsi15m: snap.rsi ?? 50,
        rsi1h: snap.rsi ?? 50,
        rsi4h: snap.rsi ?? 50,
        macd: 0,
        macdSignal: 0,
        macd15m: 0,
        macdSignal15m: 0,
        macd1h: 0,
        macdSignal1h: 0,
        adx: snap.adx ?? 20,
        adx1h: snap.adx ?? 20,
        ema20: snap.price,
        ema50: snap.price,
        ema200: snap.price,
        ema20_1h: snap.price,
        ema50_1h: snap.price,
        bbLower: snap.price * 0.96,
        bbUpper: snap.price * 1.04,
        sma20: snap.price,
        volatilityD: 4,
        atr: snap.price * 0.02,
        agent: snap,
      });
    }
  };

  const warning = screener?.warning || state?.lastWarning;
  const showQuickStart =
    Boolean(state) &&
    !quickStartDismissed &&
    (state?.openPositions.length ?? 0) === 0 &&
    (state?.closedTrades.length ?? 0) === 0;

  return (
    <div className="app-shell">
      <HeaderBar
        state={state}
        auth={auth}
        wallet={wallet}
        screenerSource={screener?.source || state?.lastSource || 'tradingview'}
        totalScreened={screener?.totalCount || state?.lastTotalMarketCount || 0}
        busyTick={busyTick}
        busyLearn={busyLearn}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={handleToggleAlerts}
        onToggleAutoTrade={() => updateConfig({ autoTrade: !state?.autoTrade })}
        onToggleAutoLearn={() => updateConfig({ autoLearn: !state?.autoLearn })}
        onChangeStrategy={(s: StrategyId) => updateConfig({ activeStrategy: s })}
        onManualTick={handleManualTick}
        onReset={handleReset}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenAuth={() => {
          fetchAuth();
          setAuthOpen(true);
        }}
        onOpenWallet={() => openWalletGate()}
      />

      {warning && (
        <div className="warn-banner">
          <AlertTriangle size={13} />
          <span>{warning}</span>
        </div>
      )}

      {showQuickStart && (
        <div className="quickstart-strip">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <Sparkles size={13} className="cyan" style={{ flexShrink: 0 }} />
            <span style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
              <strong>$100K AI Paper Desk ready.</strong> Launch in 1 click to see live multi-agent entries, equity curve &amp; self-learning:
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-sm btn-bull"
              disabled={busyTick}
              onClick={handleQuickStartAutoTrade}
            >
              <Play size={11} /> Start AI Auto-Trade
            </button>
            <button
              type="button"
              className="btn btn-sm btn-amber"
              disabled={busySim}
              onClick={() => {
                dismissQuickStart();
                handleSimulate();
              }}
            >
              <FlaskConical size={11} /> Run Walk-Forward Demo
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={dismissQuickStart}
              title="Dismiss quick start"
              aria-label="Dismiss quick start"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="app-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <main className="cockpit-main" data-mobile-view={mobileView}>
        {/* Row 1: Live Informative Animations */}
        <div className="arena-grid" data-mobile-pane={mobileLivePane}>
          <div className="mobile-subtabs" role="tablist" aria-label="Live AI views">
            <button
              type="button"
              role="tab"
              aria-selected={mobileLivePane === 'pipeline'}
              className={`tab-btn ${mobileLivePane === 'pipeline' ? 'active' : ''}`}
              onClick={() => setMobileLivePane('pipeline')}
            >
              <Bot size={13} /> AI Pipeline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileLivePane === 'positions'}
              className={`tab-btn ${mobileLivePane === 'positions' ? 'active' : ''}`}
              onClick={() => setMobileLivePane('positions')}
            >
              <Wallet size={13} /> Positions ({state?.openPositions.length ?? 0}) &amp; Log
            </button>
          </div>
          <div className="arena-pane arena-pane-pipeline">
            <LiveAgentAnimation
              snapshots={state?.pipelineSnapshots || []}
              totalScreened={screener?.totalCount || state?.lastTotalMarketCount || 0}
              tickCount={state?.tickCount || 0}
              onSelectCoinTicker={handleSelectTicker}
              onNotify={notify}
            />
          </div>
          <div className="arena-pane arena-pane-positions">
            <LivePositionStage
              openPositions={state?.openPositions || []}
              events={state?.eventLog || []}
              onClosePosition={handleClosePosition}
              onTightenStop={handleTightenStop}
            />
          </div>
        </div>

        {/* Row 2: Tabbed Single-Screen Workspace */}
        <section className="panel workspace-panel">
          <div className="panel-head workspace-desktop-head">
            <div className="tab-group" role="tablist" aria-label="Main workspace tabs">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'screener'}
                className={`tab-btn ${tab === 'screener' ? 'active' : ''}`}
                onClick={() => navigateTab('screener')}
              >
                <Radar size={13} /> TradingView Screener
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'portfolio'}
                className={`tab-btn ${tab === 'portfolio' ? 'active' : ''}`}
                onClick={() => navigateTab('portfolio')}
              >
                <Wallet size={13} /> Paper Portfolio ({state?.openPositions.length ?? 0})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'learning'}
                className={`tab-btn ${tab === 'learning' ? 'active' : ''}`}
                onClick={() => navigateTab('learning')}
              >
                <Brain size={13} /> Learning Lab (Gen #{state?.generations?.[0]?.generation ?? 0})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'leaderboard'}
                className={`tab-btn ${tab === 'leaderboard' ? 'active' : ''}`}
                onClick={() => navigateTab('leaderboard')}
              >
                <Trophy size={13} /> Leaderboard
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'token'}
                className={`tab-btn ${tab === 'token' ? 'active' : ''}`}
                onClick={() => navigateTab('token')}
              >
                <Coins size={13} /> $KANDLE &amp; Alerts
              </button>
            </div>

            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              Paper trading &amp; open-source agent research only — not financial advice.
            </span>
          </div>

          {mobileView === 'arena' && (
            <div className="mobile-subtabs mobile-arena-subtabs" role="tablist" aria-label="Arena views">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'leaderboard'}
                className={`tab-btn ${tab === 'leaderboard' ? 'active' : ''}`}
                onClick={() => setTab('leaderboard')}
              >
                <Trophy size={13} /> Leaderboard
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'token'}
                className={`tab-btn ${tab === 'token' ? 'active' : ''}`}
                onClick={() => setTab('token')}
              >
                <Coins size={13} /> $KANDLE &amp; Alerts
              </button>
            </div>
          )}

          {tab === 'screener' && (
            <ScreenerTable
              data={screener}
              loading={loadingScreener}
              query={query}
              onChangeQuery={(patch) => setQuery((prev) => ({ ...prev, ...patch }))}
              onSelectCoin={(c) => setSelectedCoin(c)}
              onQuickTrade={(c, side) => handlePlaceOrder(c, side, 5000)}
            />
          )}

          {tab === 'portfolio' && state && (
            <PaperPortfolio
              state={state}
              wallet={wallet}
              onClosePosition={handleClosePosition}
              onTightenStop={handleTightenStop}
              onNotify={notify}
            />
          )}

          {tab === 'learning' && state && (
            <LearningLab
              state={state}
              wallet={wallet}
              busyLearn={busyLearn}
              busySim={busySim}
              onLearnApply={handleLearnApply}
              onSimulate={handleSimulate}
              onTightenStop={handleTightenStop}
              onClosePosition={handleClosePosition}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenWallet={(msg) => openWalletGate(msg)}
            />
          )}

          {tab === 'leaderboard' && state && (
            <LeaderboardPanel
              state={state}
              wallet={wallet}
              autoPublish={lbAutoPublish}
              autoRefresh={lbAutoRefresh}
              onToggleAutoPublish={() => {
                setLbAutoPublish((prev) => {
                  const next = !prev;
                  localStorage.setItem('ks_lb_auto_publish', next ? '1' : '0');
                  notify(
                    next
                      ? 'Auto-Publish ON — your leaderboard score will sync automatically.'
                      : 'Auto-Publish OFF.'
                  );
                  return next;
                });
              }}
              onToggleAutoRefresh={() => {
                setLbAutoRefresh((prev) => {
                  const next = !prev;
                  localStorage.setItem('ks_lb_auto_refresh', next ? '1' : '0');
                  notify(next ? 'Leaderboard Auto-Refresh ON.' : 'Leaderboard Auto-Refresh paused.');
                  return next;
                });
              }}
              onOpenWallet={(msg) => openWalletGate(msg)}
              onNotify={notify}
            />
          )}

          {tab === 'token' && (
            <TokenTransparencyTab
              wallet={wallet}
              onOpenWallet={(msg) => openWalletGate(msg)}
              onNotify={notify}
            />
          )}
        </section>
      </main>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={mobileView === 'live' ? 'active' : ''}
          aria-current={mobileView === 'live' ? 'page' : undefined}
          onClick={() => setMobileView('live')}
        >
          <Bot size={18} aria-hidden="true" />
          <span>Live</span>
        </button>
        <button
          type="button"
          className={mobileView === 'screener' ? 'active' : ''}
          aria-current={mobileView === 'screener' ? 'page' : undefined}
          onClick={() => navigateTab('screener')}
        >
          <Radar size={18} aria-hidden="true" />
          <span>Screener</span>
        </button>
        <button
          type="button"
          className={mobileView === 'portfolio' ? 'active' : ''}
          aria-current={mobileView === 'portfolio' ? 'page' : undefined}
          onClick={() => navigateTab('portfolio')}
          style={{ position: 'relative' }}
        >
          <Wallet size={18} aria-hidden="true" />
          <span>Portfolio</span>
          {(state?.openPositions.length ?? 0) > 0 && (
            <span className="nav-badge">{state?.openPositions.length}</span>
          )}
        </button>
        <button
          type="button"
          className={mobileView === 'learning' ? 'active' : ''}
          aria-current={mobileView === 'learning' ? 'page' : undefined}
          onClick={() => navigateTab('learning')}
        >
          <Brain size={18} aria-hidden="true" />
          <span>Lab</span>
        </button>
        <button
          type="button"
          className={mobileView === 'arena' ? 'active' : ''}
          aria-current={mobileView === 'arena' ? 'page' : undefined}
          onClick={() => {
            setMobileView('arena');
            if (tab !== 'leaderboard' && tab !== 'token') setTab('leaderboard');
          }}
        >
          <Trophy size={18} aria-hidden="true" />
          <span>Arena</span>
        </button>
      </nav>

      <CoinDetailModal
        coin={selectedCoin}
        wallet={wallet}
        onClose={() => setSelectedCoin(null)}
        onPlaceOrder={handlePlaceOrder}
        onOpenWallet={(msg) => {
          setSelectedCoin(null);
          openWalletGate(msg);
        }}
        onNotify={notify}
      />

      <SettingsModal
        open={settingsOpen}
        state={state}
        wallet={wallet}
        onClose={() => setSettingsOpen(false)}
        onOpenWallet={(msg) => {
          setSettingsOpen(false);
          openWalletGate(msg);
        }}
        onSave={handleSaveSettings}
      />

      <GoogleAuthModal
        open={authOpen}
        auth={auth}
        onClose={() => setAuthOpen(false)}
        onUpdated={(nextAuth, nextState) => {
          setAuth(nextAuth);
          if (nextState) setState(nextState);
          fetchWallet();
        }}
        onNotify={notify}
      />

      <WalletModal
        open={walletOpen}
        wallet={wallet}
        highlightMessage={walletHighlight}
        onClose={() => {
          setWalletOpen(false);
          setWalletHighlight(null);
        }}
        onUpdated={(nextWallet) => {
          setWallet(nextWallet);
          if (nextWallet.connected) setWalletHighlight(null);
          fetchState();
        }}
        onNotify={notify}
      />
    </div>
  );
}
