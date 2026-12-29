import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createNoncePayload,
  formatPublicWalletState,
  refreshWalletSessionIfStale,
  resolveGateConfig,
  todayUtcKey,
  verifyWalletSignatureAndBalance,
} from './walletGate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const WALLET_FILE = path.join(DATA_DIR, 'wallet.json');
const LOCAL_SESSION_ID = 'local_dev_session';

function defaultData() {
  return {
    session: null,
    nonceRecord: null,
    wfUsageByDay: {},
  };
}

class LocalWalletStore {
  constructor() {
    this.data = this.load();
  }

  getConfig() {
    return resolveGateConfig(process.env);
  }

  load() {
    try {
      if (fs.existsSync(WALLET_FILE)) {
        const raw = JSON.parse(fs.readFileSync(WALLET_FILE, 'utf8'));
        return {
          session: raw?.session?.address ? raw.session : null,
          nonceRecord: raw?.nonceRecord || null,
          wfUsageByDay: raw?.wfUsageByDay && typeof raw.wfUsageByDay === 'object' ? raw.wfUsageByDay : {},
        };
      }
    } catch (err) {
      console.warn('[WalletStore] Failed to load wallet.json, initializing fresh:', err.message);
    }
    return defaultData();
  }

  save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(WALLET_FILE, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.warn('[WalletStore] Failed to save wallet.json:', err.message);
    }
  }

  getWalkForwardRunsToday() {
    const key = todayUtcKey();
    return Number(this.data.wfUsageByDay?.[key] || 0);
  }

  incrementWalkForwardRunsToday() {
    const key = todayUtcKey();
    const next = this.getWalkForwardRunsToday() + 1;
    this.data.wfUsageByDay = { [key]: next };
    this.save();
    return next;
  }

  issueNonce() {
    const config = this.getConfig();
    const record = createNoncePayload(LOCAL_SESSION_ID, config);
    this.data.nonceRecord = record;
    this.save();
    return record;
  }

  async getStatus(forceRefresh = false) {
    const config = this.getConfig();
    const { session, refreshed } = await refreshWalletSessionIfStale(this.data.session, config, forceRefresh);
    if (refreshed) {
      this.data.session = session;
      this.save();
    }
    return formatPublicWalletState(session, config, this.getWalkForwardRunsToday());
  }

  async verify({ address, message, signature, expectedDomain }) {
    const config = this.getConfig();
    const nonceRecord = this.data.nonceRecord;
    // Consume nonce immediately to prevent replay
    this.data.nonceRecord = null;
    this.save();

    const result = await verifyWalletSignatureAndBalance({
      address,
      message,
      signature,
      nonceRecord,
      sessionId: LOCAL_SESSION_ID,
      expectedDomain,
      config,
    });

    if (!result.ok) {
      return result;
    }

    this.data.session = result.session;
    this.save();
    return {
      ok: true,
      wallet: formatPublicWalletState(result.session, config, this.getWalkForwardRunsToday()),
    };
  }

  disconnect() {
    const config = this.getConfig();
    this.data.session = null;
    this.data.nonceRecord = null;
    this.save();
    return formatPublicWalletState(null, config, this.getWalkForwardRunsToday());
  }
}

export const walletStore = new LocalWalletStore();
