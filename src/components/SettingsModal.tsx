import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Filter,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  ActiveParams,
  PaperState,
  SettingsPreset,
  StrategyId,
  TradeDirection,
  WalletState,
} from '../types/trading';

type SettingsTab = 'engine' | 'risk' | 'filters' | 'weights';

interface SettingsDraft {
  autoTrade: boolean;
  autoLearn: boolean;
  autoLearnEvery: number;
  activeStrategy: StrategyId;
  tickIntervalMs: number;
  tradeDirection: TradeDirection;
  maxEntriesPerTick: number;
  scanExchange: string;
  scanQuote: string;
  enableMomentumDecayExit: boolean;
  activeParams: ActiveParams;
  weightPct: {
    nfi_x8: number;
    trading_agents: number;
    jesse_trend: number;
  };
}

interface SettingsModalProps {
  open: boolean;
  state: PaperState | null;
  wallet?: WalletState | null;
  onClose: () => void;
  onOpenWallet?: (msg?: string) => void;
  onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}

const FALLBACK_WEIGHTS = {
  nfi_x8: 0.36,
  trading_agents: 0.36,
  jesse_trend: 0.28,
};

function toWeightPct(weights: Record<string, number> | undefined) {
  const nfi = Math.max(0, Number(weights?.nfi_x8 ?? FALLBACK_WEIGHTS.nfi_x8));
  const ta = Math.max(0, Number(weights?.trading_agents ?? FALLBACK_WEIGHTS.trading_agents));
  const jesse = Math.max(0, Number(weights?.jesse_trend ?? FALLBACK_WEIGHTS.jesse_trend));
  const sum = nfi + ta + jesse;
  if (sum <= 0) {
    return { nfi_x8: 36, trading_agents: 36, jesse_trend: 28 };
  }
  const pNfi = Math.round((nfi / sum) * 100);
  const pTa = Math.round((ta / sum) * 100);
  const pJesse = Math.max(0, 100 - pNfi - pTa);
  return { nfi_x8: pNfi, trading_agents: pTa, jesse_trend: pJesse };
}

function buildDraftFromState(state: PaperState): SettingsDraft {
  return {
    autoTrade: state.autoTrade,
    autoLearn: state.autoLearn,
    autoLearnEvery: state.autoLearnEvery ?? 5,
    activeStrategy: state.activeStrategy,
    tickIntervalMs: state.tickIntervalMs ?? 8000,
    tradeDirection: state.tradeDirection ?? 'BOTH',
    maxEntriesPerTick: state.maxEntriesPerTick ?? 2,
    scanExchange: state.scanExchange ?? 'BINANCE',
    scanQuote: state.scanQuote ?? 'USDT',
    enableMomentumDecayExit: state.enableMomentumDecayExit !== false,
    activeParams: { ...state.activeParams },
    weightPct: toWeightPct(state.strategyWeights),
  };
}

function draftToSignature(draft: SettingsDraft): string {
  return JSON.stringify(draft);
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round(n: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

const STRATEGY_WEIGHT_META = [
  {
    id: 'nfi_x8' as const,
    label: 'NFI-X8',
    sub: 'iterativv/NostalgiaForInfinity · Pullback & MTF confluence',
    color: '#10B981',
  },
  {
    id: 'trading_agents' as const,
    label: 'TradingAgents',
    sub: 'TauricResearch/TradingAgents · 5-Stage debate pipeline',
    color: '#06B6D4',
  },
  {
    id: 'jesse_trend' as const,
    label: 'Jesse Trend + ATR',
    sub: 'jesse-ai/jesse · ADX breakout & EMA ribbon',
    color: '#F59E0B',
  },
];

export function SettingsModal({ open, state, wallet, onClose, onOpenWallet, onSave }: SettingsModalProps) {
  const titleId = useId();
  const strategyId = useId();
  const exchangeId = useId();
  const quoteId = useId();
  const gateActive = wallet ? wallet.gateMode !== 'off' : false;
  const allowedStrategies = wallet?.entitlements?.allowedStrategies || [
    'nfi_x8',
    'jesse_trend',
    'trading_agents',
    'adaptive_meta',
  ];
  const isStratLocked = (id: StrategyId) => gateActive && !allowedStrategies.includes(id);

  const [tab, setTab] = useState<SettingsTab>('engine');
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [initialSig, setInitialSig] = useState('');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const wasOpenRef = useRef(false);

  // Sync draft strictly when transitioning closed -> open so background polling doesn't overwrite edits
  useEffect(() => {
    if (open && !wasOpenRef.current && state) {
      const next = buildDraftFromState(state);
      setDraft(next);
      setInitialSig(draftToSignature(next));
      setActivePresetId(null);
      setTab('engine');
    }
    wasOpenRef.current = open;
  }, [open, state]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const presetList = useMemo<SettingsPreset[]>(() => {
    const map = state?.presets || {};
    const order = ['conservative', 'balanced', 'aggressive', 'scalper'];
    return order.map((k) => map[k]).filter(Boolean);
  }, [state?.presets]);

  if (!open || !state || !draft) return null;

  const isDirty = draftToSignature(draft) !== initialSig;

  const totalRawWeight =
    Math.max(0, draft.weightPct.nfi_x8) +
    Math.max(0, draft.weightPct.trading_agents) +
    Math.max(0, draft.weightPct.jesse_trend);

  const normalizedPct =
    totalRawWeight > 0
      ? (() => {
          const nfi = Math.round((Math.max(0, draft.weightPct.nfi_x8) / totalRawWeight) * 100);
          const ta = Math.round((Math.max(0, draft.weightPct.trading_agents) / totalRawWeight) * 100);
          return { nfi_x8: nfi, trading_agents: ta, jesse_trend: Math.max(0, 100 - nfi - ta) };
        })()
      : { nfi_x8: 36, trading_agents: 36, jesse_trend: 28 };

  const baseRR = draft.activeParams.slPct > 0 ? draft.activeParams.tpPct / draft.activeParams.slPct : 0;
  const maxExposurePct = Math.min(100, draft.activeParams.maxOpenPositions * draft.activeParams.maxAllocationPct);
  const activeMeta = state.strategiesMeta?.[draft.activeStrategy];

  const updateEngine = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) => {
    setActivePresetId(null);
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateParam = <K extends keyof ActiveParams>(key: K, value: number) => {
    setActivePresetId(null);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            activeParams: {
              ...prev.activeParams,
              [key]: value,
            },
          }
        : prev
    );
  };

  const updateWeight = (id: 'nfi_x8' | 'trading_agents' | 'jesse_trend', value: number) => {
    setActivePresetId(null);
    const clamped = Math.round(clamp(Number.isFinite(value) ? value : 0, 0, 100));
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            weightPct: {
              ...prev.weightPct,
              [id]: clamped,
            },
          }
        : prev
    );
  };

  const handleEqualizeWeights = () => {
    setActivePresetId(null);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            weightPct: { nfi_x8: 34, trading_agents: 33, jesse_trend: 33 },
          }
        : prev
    );
  };

  const handleApplyPreset = (preset: SettingsPreset) => {
    setActivePresetId(preset.id);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...preset.engine,
        activeParams: {
          ...prev.activeParams,
          ...preset.activeParams,
        },
        weightPct: toWeightPct(preset.strategyWeights),
      };
    });
  };

  const handleRestoreDefaults = () => {
    const def = state.defaultSettings;
    if (!def) return;
    setActivePresetId('balanced');
    setDraft({
      autoTrade: def.autoTrade,
      autoLearn: def.autoLearn,
      autoLearnEvery: def.autoLearnEvery,
      activeStrategy: def.activeStrategy,
      tickIntervalMs: def.tickIntervalMs,
      tradeDirection: def.tradeDirection,
      maxEntriesPerTick: def.maxEntriesPerTick,
      scanExchange: def.scanExchange,
      scanQuote: def.scanQuote,
      enableMomentumDecayExit: def.enableMomentumDecayExit,
      activeParams: { ...def.activeParams },
      weightPct: toWeightPct(def.strategyWeights),
    });
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const denom = totalRawWeight > 0 ? totalRawWeight : 100;
      const wNfi = round(Math.max(0, draft.weightPct.nfi_x8) / denom, 3);
      const wTa = round(Math.max(0, draft.weightPct.trading_agents) / denom, 3);
      const wJesse = round(Math.max(0, 1 - wNfi - wTa), 3);

      const ok = await onSave({
        autoTrade: draft.autoTrade,
        autoLearn: draft.autoLearn,
        autoLearnEvery: Math.round(clamp(draft.autoLearnEvery, 2, 25)),
        activeStrategy: draft.activeStrategy,
        tickIntervalMs: Math.round(clamp(draft.tickIntervalMs, 4000, 60000)),
        tradeDirection: draft.tradeDirection,
        maxEntriesPerTick: Math.round(clamp(draft.maxEntriesPerTick, 1, 5)),
        scanExchange: draft.scanExchange,
        scanQuote: draft.scanQuote,
        enableMomentumDecayExit: draft.enableMomentumDecayExit,
        activeParams: {
          ...draft.activeParams,
          minAdx: Math.round(clamp(draft.activeParams.minAdx, 10, 45)),
          rsiBuyCeiling: Math.round(clamp(draft.activeParams.rsiBuyCeiling, 50, 85)),
          rsiOversoldDip: Math.round(clamp(draft.activeParams.rsiOversoldDip, 20, 55)),
          minConviction: Math.round(clamp(draft.activeParams.minConviction, 40, 90)),
          minVolumeUsd: Math.round(clamp(draft.activeParams.minVolumeUsd, 100000, 100000000)),
          tpPct: round(clamp(draft.activeParams.tpPct, 1.0, 25.0), 2),
          slPct: round(clamp(draft.activeParams.slPct, 0.5, 12.0), 2),
          trailingArmPct: round(clamp(draft.activeParams.trailingArmPct, 0.5, 10.0), 2),
          trailingOffsetPct: round(clamp(draft.activeParams.trailingOffsetPct, 0.3, 5.0), 2),
          riskPerTradePct: round(clamp(draft.activeParams.riskPerTradePct, 0.25, 5.0), 2),
          maxAllocationPct: round(clamp(draft.activeParams.maxAllocationPct, 5, 50), 1),
          maxVolatilityD: round(clamp(draft.activeParams.maxVolatilityD, 3, 40), 1),
          maxOpenPositions: Math.round(clamp(draft.activeParams.maxOpenPositions, 1, 12)),
        },
        ...(isStratLocked('adaptive_meta')
          ? {}
          : {
              strategyWeights:
                totalRawWeight > 0
                  ? { nfi_x8: wNfi, trading_agents: wTa, jesse_trend: wJesse }
                  : FALLBACK_WEIGHTS,
            }),
      });

      if (ok) {
        onClose();
      }
    } finally {
      setSaving(false);
    }
  };

  const scanSec = Math.round(draft.tickIntervalMs / 1000);
  const minVolM = round(draft.activeParams.minVolumeUsd / 1e6, 1);

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className="modal-card settings-modal-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SlidersHorizontal size={15} className="cyan" />
            <h2 id={titleId} className="panel-title" style={{ fontSize: 14 }}>
              Trading AI Settings
            </h2>
            {isDirty && <span className="badge badge-amber">Unsaved changes</span>}
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close settings">
            <X size={13} /> Close
          </button>
        </div>

        {/* Presets Bar */}
        {presetList.length > 0 && (
          <div className="settings-presets-wrap">
            <div className="settings-presets-label">
              <Sparkles size={11} className="violet" />
              Quick Profiles
            </div>
            <div className="settings-presets">
              {presetList.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-btn ${activePresetId === preset.id ? 'active' : ''}`}
                  onClick={() => handleApplyPreset(preset)}
                >
                  <div className="preset-btn-head">
                    <span className="preset-name">{preset.name}</span>
                    <span className="mono preset-meta">
                      SL {preset.activeParams.slPct}% · TP {preset.activeParams.tpPct}%
                    </span>
                  </div>
                  <div className="preset-desc">{preset.description}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Section Tabs */}
        <div className="settings-tabs-bar">
          <div className="tab-group" role="tablist" aria-label="Settings sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'engine'}
              className={`tab-btn ${tab === 'engine' ? 'active' : ''}`}
              onClick={() => setTab('engine')}
            >
              <Cpu size={12} /> Engine
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'risk'}
              className={`tab-btn ${tab === 'risk' ? 'active' : ''}`}
              onClick={() => setTab('risk')}
            >
              <ShieldCheck size={12} /> Risk &amp; Exits
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'filters'}
              className={`tab-btn ${tab === 'filters' ? 'active' : ''}`}
              onClick={() => setTab('filters')}
            >
              <Filter size={12} /> Signal Filters
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'weights'}
              className={`tab-btn ${tab === 'weights' ? 'active' : ''}`}
              onClick={() => setTab('weights')}
            >
              <Scale size={12} /> Ensemble Weights
            </button>
          </div>
        </div>

        {/* Section Content */}
        <div className="settings-section-body">
          {tab === 'engine' && (
            <>
              <div className="settings-grid">
                <div className="setting-field">
                  <div className="setting-label-row">
                    <label htmlFor={strategyId} className="setting-label">Active Strategy</label>
                    <span className="badge badge-cyan">{activeMeta?.framework || 'AI'}</span>
                  </div>
                  <select
                    id={strategyId}
                    className="select"
                    value={draft.activeStrategy}
                    onChange={(e) => {
                      const next = e.target.value as StrategyId;
                      if (isStratLocked(next)) {
                        onOpenWallet?.(`Strategy "${next}" requires PRO tier ($KANDLE). Connect your wallet to unlock.`);
                        return;
                      }
                      updateEngine('activeStrategy', next);
                    }}
                  >
                    <option value="adaptive_meta">
                      {isStratLocked('adaptive_meta') ? '🔒 ' : ''}Adaptive Meta-Agent (Self-Learned)
                    </option>
                    <option value="nfi_x8">NostalgiaForInfinity X8 (Freqtrade)</option>
                    <option value="trading_agents">
                      {isStratLocked('trading_agents') ? '🔒 ' : ''}TradingAgents 5-Stage (LangGraph)
                    </option>
                    <option value="jesse_trend">Jesse Trend + ATR Trail (Jesse AI)</option>
                  </select>
                  <div className="setting-hint">
                    {activeMeta ? `${activeMeta.repo} — ${activeMeta.style}` : 'Select how signals are scored.'}
                  </div>
                </div>

                <div className="setting-field">
                  <div className="setting-label-row">
                    <span className="setting-label">Trade Direction</span>
                    <span className="mono setting-val">{draft.tradeDirection.replace('_', ' ')}</span>
                  </div>
                  <div className="segmented-control" role="group" aria-label="Allowed trade direction">
                    {([
                      { id: 'BOTH', label: 'Both Sides' },
                      { id: 'LONG_ONLY', label: 'Long Only' },
                      { id: 'SHORT_ONLY', label: 'Short Only' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`seg-btn ${draft.tradeDirection === opt.id ? 'active' : ''}`}
                        onClick={() => updateEngine('tradeDirection', opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="setting-hint">
                    Restricts auto-trade Risk Gate approval to selected direction(s).
                  </div>
                </div>
              </div>

              <div className="switch-group">
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.autoTrade}
                  className={`switch-row ${draft.autoTrade ? 'on' : ''}`}
                  onClick={() => updateEngine('autoTrade', !draft.autoTrade)}
                >
                  <div>
                    <div className="setting-label">Auto-Trade Execution</div>
                    <div className="setting-hint">Automatically open paper positions when signals clear the Risk Gate.</div>
                  </div>
                  <span className={`switch-control ${draft.autoTrade ? 'on' : ''}`} aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.autoLearn}
                  className={`switch-row ${draft.autoLearn ? 'on' : ''}`}
                  onClick={() => {
                    const learnLocked = gateActive && wallet?.tier !== 'pro' && wallet?.tier !== 'quant';
                    if (learnLocked && !draft.autoLearn) {
                      onOpenWallet?.('Auto-Learn requires PRO or QUANT tier ($KANDLE). Connect your wallet to unlock.');
                      return;
                    }
                    updateEngine('autoLearn', !draft.autoLearn);
                  }}
                >
                  <div>
                    <div className="setting-label">
                      Self-Learning Optimizer
                      {gateActive && wallet?.tier !== 'pro' && wallet?.tier !== 'quant' && (
                        <span className="badge badge-amber" style={{ marginLeft: 6, fontSize: 9 }}>
                          🔒 PRO
                        </span>
                      )}
                    </div>
                    <div className="setting-hint">
                      Automatically re-analyze performance &amp; rebalance weights every {draft.autoLearnEvery} closed trades.
                    </div>
                  </div>
                  <span className={`switch-control ${draft.autoLearn ? 'on' : ''}`} aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.enableMomentumDecayExit}
                  className={`switch-row ${draft.enableMomentumDecayExit ? 'on' : ''}`}
                  onClick={() => updateEngine('enableMomentumDecayExit', !draft.enableMomentumDecayExit)}
                >
                  <div>
                    <div className="setting-label">Momentum Decay Early Exit</div>
                    <div className="setting-hint">
                      Close losing positions early if TradingView rating reverses strongly against entry.
                    </div>
                  </div>
                  <span className={`switch-control ${draft.enableMomentumDecayExit ? 'on' : ''}`} aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              </div>

              <div className="settings-grid">
                <div className="setting-field">
                  <div className="setting-label-row">
                    <label className="setting-label">Scan Interval</label>
                    <span className="mono setting-val">{scanSec}s</span>
                  </div>
                  <div className="setting-range-row">
                    <input
                      type="range"
                      min={4}
                      max={60}
                      step={1}
                      value={scanSec}
                      onChange={(e) => updateEngine('tickIntervalMs', Number(e.target.value) * 1000)}
                    />
                    <input
                      type="number"
                      className="input mono setting-num"
                      min={4}
                      max={60}
                      step={1}
                      value={scanSec}
                      onChange={(e) => updateEngine('tickIntervalMs', clamp(Number(e.target.value) || 8, 4, 60) * 1000)}
                    />
                  </div>
                  <div className="setting-hint">Seconds between automatic live market scan cycles (4–60s).</div>
                </div>

                <div className="setting-field">
                  <div className="setting-label-row">
                    <label className="setting-label">Max Entries / Cycle</label>
                    <span className="mono setting-val">{draft.maxEntriesPerTick}</span>
                  </div>
                  <div className="setting-range-row">
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={draft.maxEntriesPerTick}
                      onChange={(e) => updateEngine('maxEntriesPerTick', Number(e.target.value))}
                    />
                    <input
                      type="number"
                      className="input mono setting-num"
                      min={1}
                      max={5}
                      step={1}
                      value={draft.maxEntriesPerTick}
                      onChange={(e) => updateEngine('maxEntriesPerTick', clamp(Number(e.target.value) || 1, 1, 5))}
                    />
                  </div>
                  <div className="setting-hint">Caps new positions opened during a single scan tick (1–5).</div>
                </div>

                <div className="setting-field">
                  <div className="setting-label-row">
                    <label className="setting-label">Auto-Learn Frequency</label>
                    <span className="mono setting-val">Every {draft.autoLearnEvery} trades</span>
                  </div>
                  <div className="setting-range-row">
                    <input
                      type="range"
                      min={2}
                      max={25}
                      step={1}
                      value={draft.autoLearnEvery}
                      onChange={(e) => updateEngine('autoLearnEvery', Number(e.target.value))}
                    />
                    <input
                      type="number"
                      className="input mono setting-num"
                      min={2}
                      max={25}
                      step={1}
                      value={draft.autoLearnEvery}
                      onChange={(e) => updateEngine('autoLearnEvery', clamp(Number(e.target.value) || 5, 2, 25))}
                    />
                  </div>
                  <div className="setting-hint">Number of closed trades between automatic AI optimization runs.</div>
                </div>

                <div className="settings-inline-pair">
                  <div className="setting-field">
                    <label htmlFor={exchangeId} className="setting-label">Scan Exchange</label>
                    <select
                      id={exchangeId}
                      className="select"
                      value={draft.scanExchange}
                      onChange={(e) => updateEngine('scanExchange', e.target.value)}
                    >
                      <option value="BINANCE">Binance</option>
                      <option value="BYBIT">Bybit</option>
                      <option value="OKX">OKX</option>
                      <option value="COINBASE">Coinbase</option>
                      <option value="KUCOIN">KuCoin</option>
                      <option value="ALL">All Exchanges</option>
                    </select>
                  </div>
                  <div className="setting-field">
                    <label htmlFor={quoteId} className="setting-label">Scan Quote</label>
                    <select
                      id={quoteId}
                      className="select"
                      value={draft.scanQuote}
                      onChange={(e) => updateEngine('scanQuote', e.target.value)}
                    >
                      <option value="USDT">USDT</option>
                      <option value="USD">USD</option>
                      <option value="BTC">BTC</option>
                      <option value="ALL">All Pairs</option>
                    </select>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'risk' && (
            <>
              <div className="risk-readout-bar">
                <div className="risk-readout-cell">
                  <span className="kpi-label">Base R:R Ratio</span>
                  <span className={`kpi-val ${baseRR >= 1.8 ? 'pos' : baseRR >= 1.2 ? 'amber' : 'neg'}`}>
                    {baseRR.toFixed(2)}x
                  </span>
                </div>
                <div className="risk-readout-cell">
                  <span className="kpi-label">Max Gross Exposure</span>
                  <span className={`kpi-val ${maxExposurePct <= 75 ? 'cyan' : 'amber'}`}>
                    {maxExposurePct.toFixed(0)}%
                  </span>
                </div>
                <div className="risk-readout-cell">
                  <span className="kpi-label">TSL Activation</span>
                  <span className="kpi-val pos">
                    +{draft.activeParams.trailingArmPct}% / -{draft.activeParams.trailingOffsetPct}%
                  </span>
                </div>
              </div>

              <div className="settings-grid">
                <RangeSettingField
                  label="Max Open Positions"
                  value={draft.activeParams.maxOpenPositions}
                  min={1}
                  max={12}
                  step={1}
                  display={`${draft.activeParams.maxOpenPositions}`}
                  hint="Maximum simultaneous active paper positions (1–12)."
                  onChange={(v) => updateParam('maxOpenPositions', Math.round(clamp(v, 1, 12)))}
                />
                <RangeSettingField
                  label="Risk per Trade (%)"
                  value={draft.activeParams.riskPerTradePct}
                  min={0.25}
                  max={5}
                  step={0.05}
                  display={`${draft.activeParams.riskPerTradePct}%`}
                  hint="Target equity risk per trade used by fractional Kelly sizing."
                  onChange={(v) => updateParam('riskPerTradePct', round(clamp(v, 0.25, 5), 2))}
                />
                <RangeSettingField
                  label="Max Allocation / Position (%)"
                  value={draft.activeParams.maxAllocationPct}
                  min={5}
                  max={50}
                  step={1}
                  display={`${draft.activeParams.maxAllocationPct}%`}
                  hint="Hard cap on notional size for any single position."
                  onChange={(v) => updateParam('maxAllocationPct', round(clamp(v, 5, 50), 1))}
                />
                <RangeSettingField
                  label="Base Take Profit (%)"
                  value={draft.activeParams.tpPct}
                  min={1}
                  max={25}
                  step={0.25}
                  display={`+${draft.activeParams.tpPct}%`}
                  hint="Minimum profit target before ATR/R:R adaptation."
                  onChange={(v) => updateParam('tpPct', round(clamp(v, 1, 25), 2))}
                />
                <RangeSettingField
                  label="Base Stop Loss (%)"
                  value={draft.activeParams.slPct}
                  min={0.5}
                  max={12}
                  step={0.1}
                  display={`-${draft.activeParams.slPct}%`}
                  hint="Minimum stop-loss distance (widens gently with high ATR)."
                  onChange={(v) => updateParam('slPct', round(clamp(v, 0.5, 12), 2))}
                />
                <RangeSettingField
                  label="Trailing Stop Arm (%)"
                  value={draft.activeParams.trailingArmPct}
                  min={0.5}
                  max={10}
                  step={0.1}
                  display={`+${draft.activeParams.trailingArmPct}%`}
                  hint="Unrealized profit threshold where Trailing Stop activates."
                  onChange={(v) => updateParam('trailingArmPct', round(clamp(v, 0.5, 10), 2))}
                />
                <RangeSettingField
                  label="Trailing Stop Offset (%)"
                  value={draft.activeParams.trailingOffsetPct}
                  min={0.3}
                  max={5}
                  step={0.05}
                  display={`${draft.activeParams.trailingOffsetPct}%`}
                  hint="Distance behind live price maintained once TSL is armed."
                  onChange={(v) => updateParam('trailingOffsetPct', round(clamp(v, 0.3, 5), 2))}
                />
                <RangeSettingField
                  label="Max Daily Volatility (%)"
                  value={draft.activeParams.maxVolatilityD}
                  min={3}
                  max={40}
                  step={0.5}
                  display={`${draft.activeParams.maxVolatilityD}%`}
                  hint="Blocks entries on hyper-volatile pairs above this daily swing."
                  onChange={(v) => updateParam('maxVolatilityD', round(clamp(v, 3, 40), 1))}
                />
                <RangeSettingField
                  label="Min 24h Liquidity ($M)"
                  value={minVolM}
                  min={0.1}
                  max={100}
                  step={0.5}
                  display={`$${minVolM}M`}
                  hint="Minimum quote volume traded to avoid thin illiquid books."
                  onChange={(v) => updateParam('minVolumeUsd', Math.round(clamp(v, 0.1, 100) * 1e6))}
                />
              </div>
            </>
          )}

          {tab === 'filters' && (
            <div className="settings-grid">
              <RangeSettingField
                label="Min Conviction (%)"
                value={draft.activeParams.minConviction}
                min={40}
                max={90}
                step={1}
                display={`${draft.activeParams.minConviction}%`}
                hint="Minimum Bull or Bear debate score required to approve an entry."
                onChange={(v) => updateParam('minConviction', Math.round(clamp(v, 40, 90)))}
              />
              <RangeSettingField
                label="Min ADX (1h)"
                value={draft.activeParams.minAdx}
                min={10}
                max={45}
                step={1}
                display={`${draft.activeParams.minAdx}`}
                hint="Filters weak/sideways markets below this 1h trend strength."
                onChange={(v) => updateParam('minAdx', Math.round(clamp(v, 10, 45)))}
              />
              <RangeSettingField
                label="RSI Buy Ceiling"
                value={draft.activeParams.rsiBuyCeiling}
                min={50}
                max={85}
                step={1}
                display={`${draft.activeParams.rsiBuyCeiling}`}
                hint="Avoids chasing overbought longs above this RSI reading."
                onChange={(v) => updateParam('rsiBuyCeiling', Math.round(clamp(v, 50, 85)))}
              />
              <RangeSettingField
                label="RSI Oversold Dip Threshold"
                value={draft.activeParams.rsiOversoldDip}
                min={20}
                max={55}
                step={1}
                display={`${draft.activeParams.rsiOversoldDip}`}
                hint="Target pullback zone for NFI-X8 dip-in-uptrend entries."
                onChange={(v) => updateParam('rsiOversoldDip', Math.round(clamp(v, 20, 55)))}
              />
            </div>
          )}

          {tab === 'weights' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {draft.activeStrategy !== 'adaptive_meta' && (
                <div className="warn-banner" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <span>
                    Ensemble weights only affect <strong>Adaptive Meta-Agent</strong>. Currently using{' '}
                    <strong>{activeMeta?.name || draft.activeStrategy}</strong>.
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      if (isStratLocked('adaptive_meta')) {
                        onOpenWallet?.('Adaptive Meta-Agent requires PRO tier ($KANDLE). Connect your wallet to unlock.');
                        return;
                      }
                      updateEngine('activeStrategy', 'adaptive_meta');
                    }}
                  >
                    {isStratLocked('adaptive_meta') ? '🔒 Unlock Meta-Agent (PRO)' : 'Switch to Meta-Agent'}
                  </button>
                </div>
              )}

              <div className="weight-summary-box" style={isStratLocked('adaptive_meta') ? { opacity: 0.55 } : undefined}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
                  <span className="setting-label">
                    Normalized Ensemble Mix (sums to 100%)
                    {isStratLocked('adaptive_meta') && (
                      <span className="badge badge-amber" style={{ marginLeft: 6, fontSize: 9 }}>
                        🔒 PRO
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={isStratLocked('adaptive_meta')}
                    onClick={handleEqualizeWeights}
                  >
                    Equalize (34/33/33)
                  </button>
                </div>
                <div className="weight-bar" role="img" aria-label="Normalized strategy weight distribution">
                  {STRATEGY_WEIGHT_META.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        width: `${normalizedPct[item.id]}%`,
                        background: item.color,
                      }}
                    />
                  ))}
                </div>
                <div className="weight-legend">
                  {STRATEGY_WEIGHT_META.map((item) => (
                    <span key={item.id} className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11 }}>
                      <span className="weight-dot" style={{ background: item.color }} />
                      {item.label}: <strong>{normalizedPct[item.id]}%</strong>
                    </span>
                  ))}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  opacity: isStratLocked('adaptive_meta') ? 0.5 : 1,
                }}
              >
                {STRATEGY_WEIGHT_META.map((item) => (
                  <div key={item.id} className="setting-field">
                    <div className="setting-label-row">
                      <span className="setting-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="weight-dot" style={{ background: item.color }} />
                        {item.label}
                      </span>
                      <span className="mono setting-val" style={{ color: item.color }}>
                        {draft.weightPct[item.id]} (eff. {normalizedPct[item.id]}%)
                      </span>
                    </div>
                    <div className="setting-range-row">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        disabled={isStratLocked('adaptive_meta')}
                        value={draft.weightPct[item.id]}
                        onChange={(e) => updateWeight(item.id, Number(e.target.value))}
                      />
                      <input
                        type="number"
                        className="input mono setting-num"
                        min={0}
                        max={100}
                        step={1}
                        disabled={isStratLocked('adaptive_meta')}
                        value={draft.weightPct[item.id]}
                        onChange={(e) => updateWeight(item.id, Number(e.target.value))}
                      />
                    </div>
                    <div className="setting-hint">{item.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="settings-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              onClick={handleRestoreDefaults}
              disabled={saving}
              title="Load default AI settings into the form (does not reset portfolio balance or open positions)"
            >
              <RotateCcw size={11} /> Restore Defaults
            </button>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Does not reset balance or open trades.
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleSave}
              disabled={saving}
            >
              <Check size={12} /> {saving ? 'Saving...' : 'Save & Apply'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface RangeSettingFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  hint: string;
  onChange: (value: number) => void;
}

function RangeSettingField({
  label,
  value,
  min,
  max,
  step,
  display,
  hint,
  onChange,
}: RangeSettingFieldProps) {
  return (
    <div className="setting-field">
      <div className="setting-label-row">
        <span className="setting-label">{label}</span>
        <span className="mono setting-val">{display}</span>
      </div>
      <div className="setting-range-row">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          type="number"
          className="input mono setting-num"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (Number.isFinite(parsed)) onChange(parsed);
          }}
        />
      </div>
      <div className="setting-hint">{hint}</div>
    </div>
  );
}
