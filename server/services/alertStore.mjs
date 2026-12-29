import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyAlertConfigPatch,
  defaultAlertConfig,
  dispatchAlertNotification,
  formatPublicAlertConfig,
  normalizeAlertConfig,
} from './alertWebhook.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');

class LocalAlertStore {
  constructor() {
    this.config = this.load();
  }

  load() {
    try {
      if (fs.existsSync(ALERTS_FILE)) {
        return normalizeAlertConfig(JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf8')));
      }
    } catch (err) {
      console.warn('[AlertStore] Failed to load alerts.json, initializing fresh:', err.message);
    }
    return defaultAlertConfig();
  }

  save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(ALERTS_FILE, JSON.stringify(this.config, null, 2));
    } catch (err) {
      console.warn('[AlertStore] Failed to save alerts.json:', err.message);
    }
  }

  getPublic(walletState) {
    return formatPublicAlertConfig(this.config, walletState);
  }

  update(patch, walletState) {
    const res = applyAlertConfigPatch(this.config, patch);
    if (!res.ok) return res;
    this.config = res.config;
    this.save();
    return { ok: true, alerts: this.getPublic(walletState) };
  }

  async sendTest(walletState) {
    const res = await dispatchAlertNotification(this.config, {
      kind: 'TEST',
      side: 'LONG',
      ticker: 'BINANCE:BTCUSDT',
      strategy: 'Adaptive Meta-Agent',
      price: 94250,
      conviction: 84,
      reason: 'Test signal triggered from KandleScope QUANT Alerts panel.',
    });
    this.config.lastSentAt = Date.now();
    this.config.lastStatus = res.ok ? res.status : res.error;
    if (res.ok) this.config.sentCount = (this.config.sentCount || 0) + 1;
    this.save();
    return { ...res, alerts: this.getPublic(walletState) };
  }
}

export const alertStore = new LocalAlertStore();
