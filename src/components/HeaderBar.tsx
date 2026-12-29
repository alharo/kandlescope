import { useState } from 'react';
import { Activity, Bell, BellOff, Brain, ChevronDown, ChevronUp, Lock, Menu, Play, Pause, RefreshCw, RotateCcw, Radar, SlidersHorizontal, Wallet, X } from 'lucide-react';
import { AuthState, PaperState, StrategyId, WalletState } from '../types/trading';
import { fmtPct, fmtUsd, fmtStrategyShort } from '../utils/format';
import { GoogleLogo } from './GoogleAuthModal';

interface HeaderBarProps {
  state: PaperState | null;
  auth: AuthState | null;
  wallet: WalletState | null;
  screenerSource: string;
  totalScreened: number;
  busyTick: boolean;
  busyLearn: boolean;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  onToggleAutoTrade: () => void;
  onToggleAutoLearn: () => void;
  onChangeStrategy: (s: StrategyId) => void;
  onManualTick: () => void;
  onReset: () => void;
  onOpenSettings: () => void;
  onOpenAuth: () => void;
  onOpenWallet: () => void;
}

export function HeaderBar({
  state,
  auth,
  wallet,
  screenerSource,
  totalScreened,
  busyTick,
  busyLearn,
  alertsEnabled,
  onToggleAlerts,
  onToggleAutoTrade,
  onToggleAutoLearn,
  onChangeStrategy,
  onManualTick,
  onReset,
  onOpenSettings,
  onOpenAuth,
  onOpenWallet,
}: HeaderBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileStatsOpen, setMobileStatsOpen] = useState(false);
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
  const gateActive = wallet ? wallet.gateMode !== 'off' : false;
  const allowedStrategies = wallet?.entitlements?.allowedStrategies || [
    'nfi_x8',
    'jesse_trend',
    'trading_agents',
    'adaptive_meta',
  ];
  const isStratLocked = (id: StrategyId) => gateActive && !allowedStrategies.includes(id);
  const autoLearnLocked = gateActive && wallet?.tier !== 'pro' && wallet?.tier !== 'quant';

  const isTV = screenerSource === 'tradingview';
  const sourceText = isTV
    ? `TradingView Live · ${totalScreened.toLocaleString('en-US')} crypto`
    : screenerSource === 'binance_fallback'
    ? `Binance Live · ${totalScreened.toLocaleString('en-US')} pairs`
    : screenerSource === 'okx_fallback'
    ? `OKX Live · ${totalScreened.toLocaleString('en-US')} pairs`
    : screenerSource === 'kucoin_fallback'
    ? `KuCoin Live · ${totalScreened.toLocaleString('en-US')} pairs`
    : `Offline Sim · ${totalScreened.toLocaleString('en-US')} pairs`;

  const walletBtnClass = wallet?.connected
    ? wallet.tier === 'quant'
      ? 'btn-primary'
      : wallet.tier === 'pro'
      ? 'btn-bull'
      : ''
    : '';

  return (
    <header className="top-header">
      <div className="header-main">
        <div className="header-brand-row">
          <div className="brand-group">
            <div className="brand-mark">
              <Radar size={16} />
            </div>
            <h1 className="brand-title">
              KandleScope
              <span className={`status-pill ${isTV ? '' : 'warn'}`}>
                <span className="status-dot" />
                <span className="status-text-full">{sourceText}</span>
                <span className="status-text-short">
                  {totalScreened > 0 ? totalScreened.toLocaleString('en-US') : 'Live'}
                </span>
              </span>
            </h1>
          </div>

          <div className="mobile-top-actions">
            <button
              type="button"
              className={`btn btn-sm ${walletBtnClass}`}
              onClick={onOpenWallet}
              aria-label="Open wallet and tier status"
            >
              <Wallet size={12} />
              {wallet?.connected ? wallet.tier.toUpperCase() : 'Wallet'}
            </button>
            <button
              type="button"
              className={`btn btn-icon ${mobileMenuOpen ? 'btn-primary' : ''}`}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle controls menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              style={{ position: 'relative' }}
            >
              {mobileMenuOpen ? <X size={14} /> : <Menu size={14} />}
              {!mobileMenuOpen && alertsEnabled && (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    top: 3,
                    right: 3,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--bull)',
                  }}
                />
              )}
            </button>
          </div>
        </div>

        <div className={`header-controls ${mobileMenuOpen ? 'mobile-expanded' : ''}`}>
          <select
            className="select header-strategy-select"
            aria-label="Active Agent Strategy"
            value={state?.activeStrategy || 'nfi_x8'}
            onChange={(e) => onChangeStrategy(e.target.value as StrategyId)}
          >
            <option value="adaptive_meta">
              {isStratLocked('adaptive_meta') ? '🔒 ' : ''}Meta-Agent (Self-Learned)
            </option>
            <option value="nfi_x8">NFI-X8 (Freqtrade)</option>
            <option value="trading_agents">
              {isStratLocked('trading_agents') ? '🔒 ' : ''}TradingAgents (5-Stage)
            </option>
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
            className={`toggle-btn header-secondary-ctrl ${!autoLearnLocked && state?.autoLearn ? 'active-amber' : ''}`}
            onClick={onToggleAutoLearn}
            title={
              autoLearnLocked
                ? 'PRO / QUANT feature — connect wallet with $KANDLE to unlock Auto-Learn'
                : `Automatically re-analyze and optimize parameters every ${state?.autoLearnEvery ?? 5} closed trades`
            }
          >
            {autoLearnLocked ? <Lock size={11} /> : <Brain size={11} />}
            Auto-Learn: {autoLearnLocked ? 'PRO' : state?.autoLearn ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onManualTick}
            disabled={busyTick || busyLearn}
          >
            <RefreshCw size={11} className={busyTick ? 'spin' : ''} />
            <span>Scan<span className="hide-xs"> Now</span></span>
          </button>

          <span className="header-divider header-secondary-ctrl" aria-hidden="true" />

          <button
            type="button"
            className={`btn btn-icon header-secondary-ctrl ${alertsEnabled ? 'btn-bull' : ''}`}
            onClick={onToggleAlerts}
            title={alertsEnabled ? 'Live Signal Alerts: ON (sound & browser notifications)' : 'Enable Live Signal Alerts (sound & browser notifications)'}
            aria-label={alertsEnabled ? 'Disable live signal alerts' : 'Enable live signal alerts'}
          >
            {alertsEnabled ? <Bell size={12} /> : <BellOff size={12} />}
            <span className="mobile-btn-label">{alertsEnabled ? 'Alerts: ON' : 'Alerts: OFF'}</span>
          </button>

          <button
            type="button"
            className="btn btn-icon header-secondary-ctrl"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenSettings();
            }}
            title="Configure Trading AI engine, risk, filters, and strategy weights"
            aria-label="Open AI Settings"
          >
            <SlidersHorizontal size={12} />
            <span className="mobile-btn-label">AI Settings</span>
          </button>

          <button
            type="button"
            className="btn btn-icon header-secondary-ctrl"
            onClick={() => {
              setMobileMenuOpen(false);
              onReset();
            }}
            title="Reset paper trading portfolio to $100,000"
            aria-label="Reset paper trading portfolio"
          >
            <RotateCcw size={12} />
            <span className="mobile-btn-label">Reset Desk</span>
          </button>

          <span className="header-divider header-secondary-ctrl" aria-hidden="true" />

          <button
            type="button"
            className={`btn header-secondary-ctrl ${walletBtnClass}`}
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenWallet();
            }}
            title={
              wallet?.connected && wallet.address
                ? `${wallet.address} · ${wallet.balanceFormatted} $${wallet.tokenSymbol} (${wallet.tier.toUpperCase()})`
                : 'Connect EVM wallet to verify $KANDLE balance & unlock PRO/QUANT tiers'
            }
          >
            <Wallet size={11} />
            {wallet?.connected && wallet.address
              ? `${wallet.tier.toUpperCase()} · ${wallet.address.slice(0, 5)}…${wallet.address.slice(-3)}`
              : 'Wallet'}
          </button>

          {auth?.activeUser ? (
            <button
              type="button"
              className="btn btn-bull header-secondary-ctrl"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAuth();
              }}
              title={`Signed in with Google (${auth.activeUser.email})`}
            >
              {auth.activeUser.picture ? (
                <img
                  src={auth.activeUser.picture}
                  alt={auth.activeUser.name}
                  referrerPolicy="no-referrer"
                  style={{ width: 16, height: 16, borderRadius: '50%', flexShrink: 0 }}
                />
              ) : (
                <span
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: 'var(--cyan-bg)',
                    border: '1px solid var(--cyan-border)',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 9,
                    fontWeight: 700,
                    color: 'var(--cyan)',
                    flexShrink: 0,
                  }}
                >
                  {auth.activeUser.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              {auth.activeUser.name.split(' ')[0]}
            </button>
          ) : (
            <button
              type="button"
              className="btn header-secondary-ctrl"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAuth();
              }}
              title="Sign in with Google to sync your paper portfolio"
            >
              <GoogleLogo size={12} />
              Sign In
            </button>
          )}
        </div>
      </div>

      <div className={`kpi-strip ${mobileStatsOpen ? 'kpi-expanded' : ''}`}>
        <div className="kpi-cell">
          <div className="kpi-stack">
            <span className="kpi-label">Paper Equity</span>
            <span className="kpi-val">{fmtUsd(equity)}</span>
          </div>
          <span className={`kpi-sub ${totalReturnPct >= 0 ? 'pos' : 'neg'}`}>
            {fmtPct(totalReturnPct)}
          </span>
        </div>
        <div className="kpi-cell kpi-secondary">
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
        <div className="kpi-cell kpi-secondary">
          <div className="kpi-stack">
            <span className="kpi-label">Realized PnL</span>
            <span className={`kpi-val ${realized >= 0 ? 'pos' : 'neg'}`}>
              {fmtUsd(realized, true)}
            </span>
          </div>
          <span className="kpi-sub">{state?.closedTrades.length ?? 0} closed</span>
        </div>
        <div className="kpi-cell kpi-secondary">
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
        <div className="kpi-cell kpi-secondary">
          <div className="kpi-stack">
            <span className="kpi-label">Profit Factor</span>
            <span className={`kpi-val ${pf >= 1.3 ? 'pos' : pf >= 1 ? 'amber' : pf > 0 ? 'neg' : ''}`}>
              {pf.toFixed(2)}
            </span>
          </div>
          <span className="kpi-sub">DD {state?.analytics?.overall?.maxDrawdownPct?.toFixed(1) ?? '0.0'}%</span>
        </div>
        <div className="kpi-cell kpi-secondary kpi-span-mobile">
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

      <button
        type="button"
        className="kpi-more-toggle"
        aria-expanded={mobileStatsOpen}
        onClick={() => setMobileStatsOpen((v) => !v)}
      >
        <span className="mono">
          {state?.openPositions.length ?? 0}/{state?.activeParams.maxOpenPositions ?? 6} open · WR {winRate.toFixed(1)}% · Gen #{gen}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          {mobileStatsOpen ? 'Less' : 'More stats'}
          {mobileStatsOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </span>
      </button>
    </header>
  );
}
