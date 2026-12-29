export type StrategyId = 'nfi_x8' | 'trading_agents' | 'jesse_trend' | 'adaptive_meta';
export type TradeDirection = 'BOTH' | 'LONG_ONLY' | 'SHORT_ONLY';

export interface StrategyMeta {
  id: StrategyId;
  name: string;
  repo: string;
  framework: string;
  style: string;
  color: string;
}

export interface AgentEvaluation {
  ticker: string;
  name: string;
  exchange: string;
  price: number;
  change: number;
  rsi: number;
  adx: number;
  recommendAll: number;
  activeStrategy: StrategyId;
  leadStrategy: StrategyId;
  agentScore: number;
  signal: 'LONG' | 'SHORT' | 'HOLD';
  verdict: string;
  approved: boolean;
  verdictReason: string;
  conviction: number;
  analysts: {
    technical: number;
    flow: number;
    volatility: number;
    sentiment: number;
  };
  debate: {
    bullScore: number;
    bearScore: number;
    edge: number;
    bullArgs: string[];
    bearArgs: string[];
  };
  trader: {
    side: 'LONG' | 'SHORT' | 'HOLD';
    entry: number;
    stopLoss: number | null;
    takeProfit: number | null;
    slPct: number;
    tpPct: number;
    rrRatio: number;
    allocationUsd: number;
    trailingArmPct: number;
    trailingOffsetPct: number;
  };
  riskChecks: Array<{ label: string; ok: boolean; detail: string }>;
  strategies: {
    nfi_x8: { score: number; signal: string; bull: number; bear: number };
    trading_agents: { score: number; signal: string; bull: number; bear: number };
    jesse_trend: { score: number; signal: string; bull: number; bear: number };
  };
  evaluatedAt: number;
}

export interface ScreenerCoin {
  ticker: string;
  name: string;
  description: string;
  exchange: string;
  close: number;
  open: number;
  high: number;
  low: number;
  change: number;
  change5m: number;
  change15m: number;
  change1h: number;
  change4h: number;
  volume: number;
  quoteVolume: number;
  marketCap: number | null;
  recommendAll: number;
  recommendMA: number;
  recommendOther: number;
  ratingLabel: 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL';
  rsi: number;
  rsi5m: number;
  rsi15m: number;
  rsi1h: number;
  rsi4h: number;
  macd: number;
  macdSignal: number;
  macd15m: number;
  macdSignal15m: number;
  macd1h: number;
  macdSignal1h: number;
  adx: number;
  adx1h: number;
  ema20: number;
  ema50: number;
  ema200: number;
  ema20_1h: number;
  ema50_1h: number;
  bbLower: number;
  bbUpper: number;
  sma20: number;
  volatilityD: number;
  atr: number;
  agent: AgentEvaluation;
}

export interface ScreenerResponse {
  source: 'tradingview' | 'binance_fallback' | 'okx_fallback' | 'kucoin_fallback' | 'offline_sim';
  totalCount: number;
  page: number;
  limit: number;
  coins: ScreenerCoin[];
  fetchedAt: number;
  warning: string | null;
}

export interface PaperPosition {
  id: string;
  ticker: string;
  name: string;
  exchange: string;
  side: 'LONG' | 'SHORT';
  strategy: StrategyId;
  leadStrategy: StrategyId;
  sourceLabel: string;
  entryPrice: number;
  currentPrice: number;
  qty: number;
  notional: number;
  entryFee: number;
  stopLoss: number;
  takeProfit: number;
  trailingStop: number | null;
  trailingArmed: boolean;
  trailingArmPct: number;
  trailingOffsetPct: number;
  highWaterMark: number;
  lowWaterMark: number;
  mfePct: number;
  maePct: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  entryRsi: number;
  entryAdx: number;
  entryRecommendAll: number;
  currentRecommendAll: number;
  entryConviction: number;
  entryReason: string;
  openedAt: number;
  priceHistory: Array<{ t: number; p: number }>;
}

export interface ClosedTrade {
  id: string;
  ticker: string;
  name: string;
  exchange: string;
  side: 'LONG' | 'SHORT';
  strategy: StrategyId;
  leadStrategy: StrategyId;
  entryPrice: number;
  exitPrice: number;
  notional: number;
  fees: number;
  pnl: number;
  pnlPct: number;
  mfePct: number;
  maePct: number;
  entryRsi: number;
  entryAdx: number;
  entryRecommendAll: number;
  entryConviction: number;
  exitReason: string;
  openedAt: number;
  closedAt: number;
  simulated?: boolean;
}

export interface EventItem {
  id: string;
  t: number;
  type:
    | 'SCAN'
    | 'DEBATE'
    | 'OPEN_LONG'
    | 'OPEN_SHORT'
    | 'TRAIL_ARMED'
    | 'TRAIL_RAISED'
    | 'TP_HIT'
    | 'SL_HIT'
    | 'AGENT_EXIT'
    | 'LEARN_APPLIED'
    | 'CONFIG';
  ticker: string;
  message: string;
}

export interface StrategyLeaderboardRow extends StrategyMeta {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  profitFactor: number;
  expectancy: number;
  expectancyPct: number;
  totalPnl: number;
  avgWinPct: number;
  avgLossPct: number;
  avgHoldMinutes: number;
  sharpeRatio: number;
  compositeScore: number;
  weight: number;
}

export interface AttributionBucket {
  label: string;
  trades: number;
  winRate: number;
  avgPnlPct: number;
  totalPnl: number;
}

export interface OngoingDiagnostic {
  positionId: string;
  ticker: string;
  name: string;
  side: 'LONG' | 'SHORT';
  strategy: StrategyId;
  unrealizedPnlPct: number;
  mfePct: number;
  maePct: number;
  giveBackPct: number;
  recDrift: number;
  action: 'HOLD_STRONG' | 'TIGHTEN_TSL' | 'MOVE_SL_BREAKEVEN' | 'WATCH_RISK' | 'EXIT_DECAY';
  severity: 'ok' | 'info' | 'warn' | 'danger';
  message: string;
}

export interface LearningAnalytics {
  overall: {
    totalTrades: number;
    wins: number;
    losses: number;
    winRate: number;
    profitFactor: number;
    expectancy: number;
    expectancyPct: number;
    totalPnl: number;
    avgWinPct: number;
    avgLossPct: number;
    avgHoldMinutes: number;
    sharpeRatio: number;
    maxDrawdownPct: number;
  };
  strategyLeaderboard: StrategyLeaderboardRow[];
  bestStrategyId: StrategyId;
  bestStrategyName: string;
  rsiAttribution: AttributionBucket[];
  adxAttribution: AttributionBucket[];
  ongoingDiagnostics: OngoingDiagnostic[];
  avgMfeWin: number;
  avgGiveBack: number;
  analyzedAt: number;
}

export interface ActiveParams {
  minAdx: number;
  rsiBuyCeiling: number;
  rsiOversoldDip: number;
  minConviction: number;
  minVolumeUsd: number;
  tpPct: number;
  slPct: number;
  trailingArmPct: number;
  trailingOffsetPct: number;
  riskPerTradePct: number;
  maxAllocationPct: number;
  maxVolatilityD: number;
  maxOpenPositions: number;
}

export interface GenerationRecord {
  generation: number;
  trigger: string;
  createdAt: number;
  totalTradesAnalyzed: number;
  openPositionsAnalyzed: number;
  winRateAtLearn: number;
  profitFactorAtLearn: number;
  bestStrategyId: StrategyId;
  bestStrategyName: string;
  beforeParams: ActiveParams;
  afterParams: ActiveParams;
  beforeWeights: Record<string, number>;
  afterWeights: Record<string, number>;
  findings: string[];
  changes: string[];
}

export interface SettingsPreset {
  id: string;
  name: string;
  description: string;
  engine: {
    autoTrade?: boolean;
    autoLearn?: boolean;
    autoLearnEvery?: number;
    activeStrategy?: StrategyId;
    tickIntervalMs?: number;
    tradeDirection?: TradeDirection;
    maxEntriesPerTick?: number;
    scanExchange?: string;
    scanQuote?: string;
    enableMomentumDecayExit?: boolean;
  };
  activeParams: ActiveParams;
  strategyWeights: Record<string, number>;
}

export interface DefaultSettings {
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
  strategyWeights: Record<string, number>;
}

export interface PaperState {
  initialBalance: number;
  cash: number;
  equity: number;
  realizedPnl: number;
  unrealizedPnl: number;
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
  tickCount: number;
  lastTickAt: number | null;
  lastSource: string;
  lastTotalMarketCount: number;
  lastWarning: string | null;
  activeParams: ActiveParams;
  strategyWeights: Record<string, number>;
  openPositions: PaperPosition[];
  closedTrades: ClosedTrade[];
  equityCurve: Array<{ t: number; equity: number; realized: number }>;
  eventLog: EventItem[];
  pipelineSnapshots: AgentEvaluation[];
  generations: GenerationRecord[];
  analytics: LearningAnalytics;
  strategiesMeta: Record<StrategyId, StrategyMeta>;
  presets?: Record<string, SettingsPreset>;
  defaultSettings?: DefaultSettings;
}

export interface AuthUser {
  id: string;
  provider: 'google';
  email: string;
  name: string;
  picture: string;
  signedInAt: number;
}

export interface AuthState {
  googleClientId: string;
  clientIdManagedByEnv: boolean;
  activeUser: AuthUser | null;
}

export type WalletTier = 'free' | 'pro' | 'quant';

export interface WalletEntitlements {
  tier: WalletTier;
  allowedStrategies: StrategyId[];
  maxWalkForwardRunsPerDay: number;
  minPollIntervalMs: number;
  webhookAlertsEnabled: boolean;
  pulseScopeSentimentEnabled: boolean;
}

export interface WalletState {
  connected: boolean;
  address: string | null;
  chainId: number;
  chainName: string;
  rpcUrl: string;
  explorerUrl: string;
  blockscoutUrl?: string;
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
  proMin: number;
  quantMin: number;
  dexBuyUrl?: string;
  lpLockUrl?: string;
  vestingUrl?: string;
  treasuryAddress?: string;
  balanceNumber: number;
  balanceFormatted: string;
  tier: WalletTier;
  entitlements: WalletEntitlements;
  walkForwardRunsToday: number;
  balanceCheckedAt: number | null;
  gateMode: 'off' | 'testnet' | 'mainnet';
}

export type AlertChannel = 'discord' | 'telegram' | 'webhook';

export interface AlertConfigState {
  unlocked: boolean;
  enabled: boolean;
  channel: AlertChannel;
  hasWebhookUrl: boolean;
  webhookUrlPreview: string;
  hasTelegramToken: boolean;
  telegramChatId: string;
  minConviction: number;
  notifyOnOpen: boolean;
  notifyOnClose: boolean;
  lastSentAt: number | null;
  lastStatus: string | null;
  sentCount: number;
}

export interface PulseSentimentHeadline {
  title: string;
  link: string;
  source: string;
  publishedAt: number | null;
  score: number;
  sentiment: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
}

export interface PulseSentimentResponse {
  ok: boolean;
  engine: string;
  symbol: string;
  query: string;
  score: number;
  label: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  counts: {
    bullish: number;
    neutral: number;
    bearish: number;
    total: number;
  };
  headlines: PulseSentimentHeadline[];
  fetchedAt: number;
  cached: boolean;
}

export interface LeaderboardEntry {
  id: string;
  displayName: string;
  tier: WalletTier;
  walletShort?: string | null;
  equity: number;
  returnPct: number;
  winRate: number;
  profitFactor: number;
  trades: number;
  activeStrategy: StrategyId;
  generation: number;
  updatedAt: number;
  isSelf?: boolean;
}
