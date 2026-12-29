import {
  createPublicClient,
  formatUnits,
  getAddress,
  http,
  isAddress,
  verifyMessage,
} from 'viem';
import {
  createSiweMessage,
  parseSiweMessage,
  validateSiweMessage,
} from 'viem/siwe';

export const DEFAULT_KANDLE_CONFIG = {
  gateMode: 'testnet', // 'off' | 'testnet' | 'mainnet'
  chainId: 84532, // Base Sepolia (8453 for Base Mainnet)
  chainName: 'Base Sepolia',
  rpcUrl: 'https://sepolia.base.org',
  explorerUrl: 'https://sepolia.basescan.org',
  tokenAddress: '0x24a2b46e0861f0831dbde17f81d83ed38442ee46',
  tokenSymbol: 'KANDLE',
  tokenDecimals: 18,
  proMin: 10000,
  quantMin: 50000,
  nonceTtlMs: 5 * 60 * 1000,
  balanceCacheTtlMs: 15 * 60 * 1000,
};

const ERC20_BALANCE_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
];

function randomHex(byteLen = 16) {
  const bytes = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function resolveGateConfig(env = {}) {
  const rawMode = String(env?.KANDLE_GATE_MODE || DEFAULT_KANDLE_CONFIG.gateMode).trim().toLowerCase();
  const gateMode = rawMode === 'off' || rawMode === 'mainnet' ? rawMode : 'testnet';

  const chainId = Number(env?.KANDLE_CHAIN_ID || (gateMode === 'mainnet' ? 8453 : DEFAULT_KANDLE_CONFIG.chainId));
  const chainName =
    String(env?.KANDLE_CHAIN_NAME || '').trim() ||
    (chainId === 8453 ? 'Base Mainnet' : chainId === 84532 ? 'Base Sepolia' : `Chain ${chainId}`);
  const rpcUrl =
    String(env?.KANDLE_RPC_URL || '').trim() ||
    (chainId === 8453 ? 'https://mainnet.base.org' : DEFAULT_KANDLE_CONFIG.rpcUrl);
  const explorerUrl =
    String(env?.KANDLE_EXPLORER_URL || '').trim() ||
    (chainId === 8453 ? 'https://basescan.org' : DEFAULT_KANDLE_CONFIG.explorerUrl);
  const blockscoutUrl =
    chainId === 8453
      ? 'https://base.blockscout.com'
      : chainId === 84532
      ? 'https://base-sepolia.blockscout.com'
      : '';
  const tokenAddress = String(env?.KANDLE_TOKEN_ADDRESS || DEFAULT_KANDLE_CONFIG.tokenAddress).trim();
  const tokenSymbol = String(env?.KANDLE_TOKEN_SYMBOL || DEFAULT_KANDLE_CONFIG.tokenSymbol).trim();
  const proMin = Math.max(1, Number(env?.KANDLE_PRO_MIN || DEFAULT_KANDLE_CONFIG.proMin));
  const quantMin = Math.max(proMin, Number(env?.KANDLE_QUANT_MIN || DEFAULT_KANDLE_CONFIG.quantMin));
  const dexBuyUrl = String(env?.KANDLE_DEX_BUY_URL || '').trim();
  const lpLockUrl = String(env?.KANDLE_LP_LOCK_URL || '').trim();
  const vestingUrl = String(env?.KANDLE_VESTING_URL || '').trim();
  const treasuryAddress = String(env?.KANDLE_TREASURY_ADDRESS || '').trim();

  return {
    gateMode,
    chainId,
    chainName,
    rpcUrl,
    explorerUrl,
    blockscoutUrl,
    tokenAddress,
    tokenSymbol,
    tokenDecimals: DEFAULT_KANDLE_CONFIG.tokenDecimals,
    proMin,
    quantMin,
    dexBuyUrl,
    lpLockUrl,
    vestingUrl,
    treasuryAddress,
    nonceTtlMs: DEFAULT_KANDLE_CONFIG.nonceTtlMs,
    balanceCacheTtlMs: DEFAULT_KANDLE_CONFIG.balanceCacheTtlMs,
  };
}

export function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

export function computeTier(balanceNumber, config) {
  if (balanceNumber >= config.quantMin) return 'quant';
  if (balanceNumber >= config.proMin) return 'pro';
  return 'free';
}

export function getEntitlements(tier, gateMode = 'testnet') {
  const effectiveTier = gateMode === 'off' ? 'quant' : tier;

  if (effectiveTier === 'quant') {
    return {
      tier: effectiveTier,
      allowedStrategies: ['nfi_x8', 'jesse_trend', 'trading_agents', 'adaptive_meta'],
      maxWalkForwardRunsPerDay: 9999,
      minPollIntervalMs: 3000,
      webhookAlertsEnabled: true,
      pulseScopeSentimentEnabled: true,
    };
  }

  if (effectiveTier === 'pro') {
    return {
      tier: effectiveTier,
      allowedStrategies: ['nfi_x8', 'jesse_trend', 'trading_agents', 'adaptive_meta'],
      maxWalkForwardRunsPerDay: 20,
      minPollIntervalMs: 5000,
      webhookAlertsEnabled: false,
      pulseScopeSentimentEnabled: false,
    };
  }

  return {
    tier: 'free',
    allowedStrategies: ['nfi_x8', 'jesse_trend'],
    maxWalkForwardRunsPerDay: 2,
    minPollIntervalMs: 8000,
    webhookAlertsEnabled: false,
    pulseScopeSentimentEnabled: false,
  };
}

export function buildSignMessage({
  address,
  domain,
  uri,
  sessionId,
  nonce,
  issuedAt,
  expirationTime,
  chainId,
  tokenSymbol,
}) {
  const checksummed = getAddress(address);
  return createSiweMessage({
    domain: domain || 'kandlescope.pages.dev',
    address: checksummed,
    statement: `Sign in to KandleScope to verify your $${tokenSymbol} balance. Off-chain signature only (no gas fee).`,
    uri: uri || `https://${domain || 'kandlescope.pages.dev'}`,
    version: '1',
    chainId: Number(chainId),
    nonce,
    issuedAt: issuedAt ? new Date(issuedAt) : new Date(),
    expirationTime: expirationTime ? new Date(expirationTime) : undefined,
    requestId: sessionId || undefined,
  });
}

export function createNoncePayload(sessionId, config) {
  const nonce = randomHex(16);
  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expiresAt = now + config.nonceTtlMs;
  const expirationTime = new Date(expiresAt).toISOString();
  return {
    nonce,
    sessionId,
    issuedAt,
    expiresAt,
    expirationTime,
    chainId: config.chainId,
    tokenSymbol: config.tokenSymbol,
  };
}

export function formatBalanceNumber(num) {
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1000) {
    return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export async function readTokenBalance(address, config) {
  if (!isAddress(address)) {
    throw new Error('Invalid wallet address.');
  }
  if (!isAddress(config.tokenAddress)) {
    throw new Error('KANDLE_TOKEN_ADDRESS is not configured.');
  }

  const checksummed = getAddress(address);
  const tokenAddr = getAddress(config.tokenAddress);

  const client = createPublicClient({
    transport: http(config.rpcUrl, { timeout: 10_000 }),
  });

  const rawBalance = await client.readContract({
    address: tokenAddr,
    abi: ERC20_BALANCE_ABI,
    functionName: 'balanceOf',
    args: [checksummed],
  });

  const decimals = config.tokenDecimals || 18;
  const decimalStr = formatUnits(rawBalance, decimals);
  const balanceNumber = Number(decimalStr);

  return {
    address: checksummed,
    rawBalance: rawBalance.toString(),
    balanceNumber: Number.isFinite(balanceNumber) ? balanceNumber : 0,
    balanceFormatted: formatBalanceNumber(balanceNumber),
    decimals,
  };
}

export async function verifyWalletSignatureAndBalance({
  address,
  message,
  signature,
  nonceRecord,
  sessionId,
  expectedDomain,
  config,
}) {
  if (!address || !isAddress(address)) {
    return { ok: false, status: 400, error: 'Invalid Ethereum wallet address.' };
  }
  if (!message || typeof message !== 'string') {
    return { ok: false, status: 400, error: 'Missing signed EIP-4361 (SIWE) message.' };
  }
  if (!signature || typeof signature !== 'string' || !signature.startsWith('0x')) {
    return { ok: false, status: 400, error: 'Missing wallet signature.' };
  }
  if (!nonceRecord || !nonceRecord.nonce) {
    return { ok: false, status: 400, error: 'Verification nonce missing or already used. Please try connecting again.' };
  }
  if (Date.now() > nonceRecord.expiresAt) {
    return { ok: false, status: 400, error: 'Verification nonce expired. Please try connecting again.' };
  }

  const checksummed = getAddress(address);

  let parsed;
  try {
    parsed = parseSiweMessage(message);
  } catch (err) {
    return { ok: false, status: 400, error: `Invalid EIP-4361 (SIWE) message format: ${err.message}` };
  }

  const siweValid = validateSiweMessage({
    message: parsed,
    address: checksummed,
    domain: expectedDomain || undefined,
    nonce: nonceRecord.nonce,
    time: new Date(),
  });

  if (!siweValid) {
    return {
      ok: false,
      status: 400,
      error: 'SIWE message validation failed (domain, address, nonce, or expiration mismatch).',
    };
  }

  if (Number(parsed.chainId) !== Number(config.chainId)) {
    return {
      ok: false,
      status: 400,
      error: `SIWE chain ID mismatch (expected ${config.chainId}, got ${parsed.chainId}).`,
    };
  }

  if (sessionId && parsed.requestId && parsed.requestId !== sessionId) {
    return { ok: false, status: 400, error: 'SIWE session binding mismatch.' };
  }

  let valid = false;
  try {
    valid = await verifyMessage({
      address: checksummed,
      message,
      signature,
    });
  } catch (err) {
    return { ok: false, status: 401, error: `Signature verification failed: ${err.message}` };
  }

  if (!valid) {
    return { ok: false, status: 401, error: 'Invalid wallet signature.' };
  }

  let balanceInfo;
  try {
    balanceInfo = await readTokenBalance(checksummed, config);
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `Failed to read $${config.tokenSymbol} balance on ${config.chainName}: ${err.message}`,
    };
  }

  const tier = computeTier(balanceInfo.balanceNumber, config);
  const now = Date.now();

  const session = {
    address: checksummed,
    chainId: config.chainId,
    rawBalance: balanceInfo.rawBalance,
    balanceNumber: balanceInfo.balanceNumber,
    balanceFormatted: balanceInfo.balanceFormatted,
    tier,
    verifiedAt: now,
    balanceCheckedAt: now,
  };

  return { ok: true, session };
}

export async function refreshWalletSessionIfStale(session, config, force = false) {
  if (!session || !session.address) return { session: null, refreshed: false };
  const ageMs = Date.now() - (session.balanceCheckedAt || 0);
  if (!force && ageMs < config.balanceCacheTtlMs) {
    return { session, refreshed: false };
  }
  try {
    const balanceInfo = await readTokenBalance(session.address, config);
    const updated = {
      ...session,
      chainId: config.chainId,
      rawBalance: balanceInfo.rawBalance,
      balanceNumber: balanceInfo.balanceNumber,
      balanceFormatted: balanceInfo.balanceFormatted,
      tier: computeTier(balanceInfo.balanceNumber, config),
      balanceCheckedAt: Date.now(),
    };
    return { session: updated, refreshed: true };
  } catch {
    return { session, refreshed: false };
  }
}

export function formatPublicWalletState(session, config, walkForwardRunsToday = 0) {
  const connected = Boolean(session?.address);
  const tier = connected ? computeTier(session.balanceNumber || 0, config) : 'free';
  const entitlements = getEntitlements(tier, config.gateMode);

  return {
    connected,
    address: connected ? session.address : null,
    chainId: config.chainId,
    chainName: config.chainName,
    rpcUrl: config.rpcUrl,
    explorerUrl: config.explorerUrl,
    blockscoutUrl: config.blockscoutUrl || '',
    tokenAddress: config.tokenAddress,
    tokenSymbol: config.tokenSymbol,
    tokenDecimals: config.tokenDecimals,
    proMin: config.proMin,
    quantMin: config.quantMin,
    dexBuyUrl: config.dexBuyUrl || '',
    lpLockUrl: config.lpLockUrl || '',
    vestingUrl: config.vestingUrl || '',
    treasuryAddress: config.treasuryAddress || '',
    balanceNumber: connected ? session.balanceNumber || 0 : 0,
    balanceFormatted: connected ? session.balanceFormatted || '0' : '0',
    tier,
    entitlements,
    walkForwardRunsToday: Number(walkForwardRunsToday) || 0,
    balanceCheckedAt: connected ? session.balanceCheckedAt || null : null,
    gateMode: config.gateMode,
  };
}

export function checkStrategyAccess(strategyId, walletState) {
  if (!strategyId || walletState.gateMode === 'off') return { ok: true };
  const allowed = walletState.entitlements?.allowedStrategies || [];
  if (allowed.includes(strategyId)) return { ok: true };
  return {
    ok: false,
    status: 403,
    code: 'TOKEN_GATE_REQUIRED',
    requiredTier: 'pro',
    error: `Strategy "${strategyId}" requires PRO tier (hold >= ${walletState.proMin.toLocaleString('en-US')} $${walletState.tokenSymbol}). Connect your wallet to unlock.`,
  };
}

export function enforceStrategyAccess(state, walletState) {
  if (!state || !walletState || walletState.gateMode === 'off') return false;
  let changed = false;
  const allowed = walletState.entitlements?.allowedStrategies || ['nfi_x8', 'jesse_trend'];
  if (!allowed.includes(state.activeStrategy)) {
    state.activeStrategy = allowed[0] || 'nfi_x8';
    changed = true;
  }
  const isProOrQuant = walletState.tier === 'pro' || walletState.tier === 'quant';
  if (!isProOrQuant && state.autoLearn) {
    state.autoLearn = false;
    changed = true;
  }
  return changed;
}

export function checkWalkForwardAccess(walletState) {
  if (walletState.gateMode === 'off') return { ok: true };
  const maxRuns = walletState.entitlements?.maxWalkForwardRunsPerDay ?? 2;
  const used = walletState.walkForwardRunsToday ?? 0;
  if (used < maxRuns) return { ok: true };
  const nextTier = walletState.tier === 'free' ? 'pro' : 'quant';
  const nextMin = nextTier === 'pro' ? walletState.proMin : walletState.quantMin;
  return {
    ok: false,
    status: 403,
    code: 'TOKEN_GATE_REQUIRED',
    requiredTier: nextTier,
    error: `Daily Walk-Forward Simulation limit reached (${used}/${maxRuns}). Hold >= ${nextMin.toLocaleString('en-US')} $${walletState.tokenSymbol} to unlock ${nextTier.toUpperCase()} tier.`,
  };
}

export function checkLearnApplyAccess(walletState) {
  if (!walletState || walletState.gateMode === 'off') return { ok: true };
  if (walletState.tier === 'pro' || walletState.tier === 'quant') return { ok: true };
  return {
    ok: false,
    status: 403,
    code: 'TOKEN_GATE_REQUIRED',
    requiredTier: 'pro',
    error: `Analyze & Apply Best requires PRO or QUANT tier (hold >= ${walletState.proMin.toLocaleString('en-US')} $${walletState.tokenSymbol}). Connect your wallet to unlock.`,
  };
}
