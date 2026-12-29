import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Brain, Coins, Radar, Wallet } from 'lucide-react';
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
import { AuthState, PaperState, ScreenerCoin, ScreenerResponse, StrategyId, WalletState } from './types/trading';

type TabKey = 'screener' | 'portfolio' | 'learning' | 'token';

export default function App() {
  const [tab, setTab] = useState<TabKey>('screener');
  const [state, setState] = useState<PaperState | null>(null);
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
      if (json.state) setState(json.state);
      if (json.record) {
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
        setTab('learning');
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

  const handleSelectTicker = (ticker: string) => {
    const match = screener?.coins.find((c) => c.ticker === ticker);
    if (match) setSelectedCoin(match);
  };

  const warning = screener?.warning || state?.lastWarning;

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

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 14,
            right: 14,
            zIndex: 80,
            padding: '7px 12px',
            borderRadius: 8,
            background: '#111a28',
            border: '1px solid var(--cyan-border)',
            color: '#e5edf5',
            boxShadow: '0 8px 24px rgba(0,0,0,0.48)',
            fontSize: 11.5,
            fontWeight: 500,
          }}
        >
          {toast}
        </div>
      )}

      <main className="cockpit-main">
        {/* Row 1: Live Informative Animations */}
        <div className="arena-grid">
          <LiveAgentAnimation
            snapshots={state?.pipelineSnapshots || []}
            totalScreened={screener?.totalCount || state?.lastTotalMarketCount || 0}
            tickCount={state?.tickCount || 0}
            onSelectCoinTicker={handleSelectTicker}
          />
          <LivePositionStage
            openPositions={state?.openPositions || []}
            events={state?.eventLog || []}
            onClosePosition={handleClosePosition}
            onTightenStop={handleTightenStop}
          />
        </div>

        {/* Row 2: Tabbed Single-Screen Workspace */}
        <section className="panel workspace-panel">
          <div className="panel-head">
            <div className="tab-group" role="tablist" aria-label="Main workspace tabs">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'screener'}
                className={`tab-btn ${tab === 'screener' ? 'active' : ''}`}
                onClick={() => setTab('screener')}
              >
                <Radar size={13} /> TradingView Screener
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'portfolio'}
                className={`tab-btn ${tab === 'portfolio' ? 'active' : ''}`}
                onClick={() => setTab('portfolio')}
              >
                <Wallet size={13} /> Paper Portfolio ({state?.openPositions.length ?? 0})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'learning'}
                className={`tab-btn ${tab === 'learning' ? 'active' : ''}`}
                onClick={() => setTab('learning')}
              >
                <Brain size={13} /> Learning Lab (Gen #{state?.generations?.[0]?.generation ?? 0})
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

            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
              Paper trading &amp; open-source agent research only — not financial advice.
            </span>
          </div>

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
              onClosePosition={handleClosePosition}
              onTightenStop={handleTightenStop}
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
              onOpenWallet={() => openWalletGate()}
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

      <CoinDetailModal
        coin={selectedCoin}
        wallet={wallet}
        onClose={() => setSelectedCoin(null)}
        onPlaceOrder={handlePlaceOrder}
        onOpenWallet={(msg) => {
          setSelectedCoin(null);
          openWalletGate(msg);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        state={state}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      <GoogleAuthModal
        open={authOpen}
        auth={auth}
        onClose={() => setAuthOpen(false)}
        onUpdated={(nextAuth, nextState) => {
          setAuth(nextAuth);
          if (nextState) setState(nextState);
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
        }}
        onNotify={notify}
      />
    </div>
  );
}
