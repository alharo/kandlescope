import { Activity, Brain, Link2, Play, Pause, RefreshCw, RotateCcw, Radar } from 'lucide-react';
import { ConnectionState, PaperState, StrategyId } from '../types/trading';
import { fmtPct, fmtUsd, fmtStrategyShort } from '../utils/format';

interface HeaderBarProps {
  state: PaperState | null;
  connections: ConnectionState | null;
  screenerSource: string;
  totalScreened: number;
  busyTick: boolean;
  busyLearn: boolean;
  onToggleAutoTrade: () => void;
  onToggleAutoLearn: () => void;
  onChangeStrategy: (s: StrategyId) => void;
  onManualTick: () => void;
  onReset: () => void;
  onOpenConnect: () => void;
}

export function HeaderBar({
  state,
  connections,
  screenerSource,
  totalScreened,
  busyTick,
  busyLearn,
  onToggleAutoTrade,
  onToggleAutoLearn,
  onChangeStrategy,
  onManualTick,
  onReset,
  onOpenConnect,
}: HeaderBarProps) {
  const equity = state?.equity ?? 100000;
  const cash = state?.cash ?? 100000;
  const initial = state?.initialBalance ?? 100000;
  const totalReturnPct = initial > 0 ? ((equity - initial) / initial) * 100 : 0;
  const realized = state?.realizedPnl ?? 0;
  const unrealized = state?.unrealizedPnl ?? 0;
  const winRate = state?.analytics?.overall?.winRate ?? 0;
  const pf = state?.analytics?.overall?.profitFactor ?? 0;
  const gen = state?.generations?.[0]?.generation ?? 0;
  const bestStrat = state?.analytics?.bestStrategyId ?? 'adaptive_meta';

  const isTV = screenerSource === 'tradingview';
  const sourceText = isTV
    ? `TradingView Live · ${totalScreened.toLocaleString('en-US')} crypto`
    : screenerSource === 'binance_fallback'
    ? `Binance Fallback · ${totalScreened.toLocaleString('en-US')} pairs`
    : `Offline Sim · ${totalScreened.toLocaleString('en-US')} pairs`;

  return (
    <header className="top-header">
      <div className="header-main">
        <div className="brand-group">
          <div className="brand-mark">
            <Radar size={16} />
          </div>
          <h1 className="brand-title">
            KandleScope
            <span className={`status-pill ${isTV ? '' : 'warn'}`}>
              <span className="status-dot" />
              {sourceText}
            </span>
          </h1>
        </div>

        <div className="header-controls">
          <select
            className="select"
            aria-label="Active Agent Strategy"
            value={state?.activeStrategy || 'adaptive_meta'}
            onChange={(e) => onChangeStrategy(e.target.value as StrategyId)}
          >
            <option value="adaptive_meta">Meta-Agent (Self-Learned)</option>
            <option value="nfi_x8">NFI-X8 (Freqtrade)</option>
            <option value="trading_agents">TradingAgents (5-Stage)</option>
            <option value="jesse_trend">Jesse Trend + ATR Trail</option>
          </select>

          <button
            type="button"
            className={`toggle-btn ${state?.autoTrade ? 'active' : ''}`}
            onClick={onToggleAutoTrade}
            title="Automatically execute paper trades on every scan cycle"
          >
            {state?.autoTrade ? <Pause size={11} /> : <Play size={11} />}
            Auto-Trade: {state?.autoTrade ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            className={`toggle-btn ${state?.autoLearn ? 'active-amber' : ''}`}
            onClick={onToggleAutoLearn}
            title="Automatically re-analyze and optimize parameters every 5 closed trades"
          >
            <Brain size={11} />
            Auto-Learn: {state?.autoLearn ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onManualTick}
            disabled={busyTick || busyLearn}
          >
            <RefreshCw size={11} className={busyTick ? 'spin' : ''} />
            Scan Now
          </button>

          <button
            type="button"
            className="btn"
            onClick={onReset}
            title="Reset paper trading portfolio to $100,000"
          >
            <RotateCcw size={11} />
            Reset
          </button>

          <button
            type="button"
            className={`btn ${connections?.activeUser || connections?.broker.connected ? 'btn-bull' : ''}`}
            onClick={onOpenConnect}
            title="Sign in with Google, connect Alpaca/Binance paper broker, or configure TradingView webhook"
          >
            <Link2 size={11} />
            {connections?.activeUser
              ? connections.activeUser.name.split(' ')[0]
              : 'Connect'}
            {connections?.broker.connected && (
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: '#10B981',
                  display: 'inline-block',
                }}
              />
            )}
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">
              Paper Equity
              {connections?.broker.connected && (
                <span className="pos" style={{ marginLeft: 4, fontSize: 9.5, fontWeight: 700 }}>
                  · {connections.broker.provider === 'alpaca_paper' ? 'Alpaca' : 'Binance'}
                </span>
              )}
            </span>
            <span className="kpi-val">{fmtUsd(equity)}</span>
          </div>
          <span className={`kpi-sub ${totalReturnPct >= 0 ? 'pos' : 'neg'}`}>
            {fmtPct(totalReturnPct)}
          </span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Available Cash</span>
            <span className="kpi-val">{fmtUsd(cash)}</span>
          </div>
          <span className="kpi-sub">
            {state?.openPositions.length ?? 0}/{state?.activeParams.maxOpenPositions ?? 6} open
          </span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Unrealized PnL</span>
            <span className={`kpi-val ${unrealized >= 0 ? 'pos' : 'neg'}`}>
              {fmtUsd(unrealized, true)}
            </span>
          </div>
          <span className="kpi-sub">MTM</span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Realized PnL</span>
            <span className={`kpi-val ${realized >= 0 ? 'pos' : 'neg'}`}>
              {fmtUsd(realized, true)}
            </span>
          </div>
          <span className="kpi-sub">{state?.closedTrades.length ?? 0} closed</span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Win Rate</span>
            <span className={`kpi-val ${winRate >= 50 ? 'pos' : winRate > 0 ? 'amber' : ''}`}>
              {winRate.toFixed(1)}%
            </span>
          </div>
          <span className="kpi-sub">
            {state?.analytics?.overall?.wins ?? 0}W/{state?.analytics?.overall?.losses ?? 0}L
          </span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Profit Factor</span>
            <span className={`kpi-val ${pf >= 1.3 ? 'pos' : pf >= 1 ? 'amber' : pf > 0 ? 'neg' : ''}`}>
              {pf.toFixed(2)}
            </span>
          </div>
          <span className="kpi-sub">DD {state?.analytics?.overall?.maxDrawdownPct?.toFixed(1) ?? '0.0'}%</span>
        </div>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">AI Generation</span>
            <span className="kpi-val cyan">
              <Activity size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} />
              Gen #{gen}
            </span>
          </div>
          <span className="kpi-sub">{fmtStrategyShort(bestStrat)}</span>
        </div>
      </div>
    </header>
  );
}
