import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const CONFIG_FILE = path.join(DATA_DIR, 'connections.json');

function genToken() {
  return `tv_wh_${crypto.randomBytes(12).toString('hex')}`;
}

function maskKey(k) {
  if (!k || k.length < 8) return k ? '••••' : '';
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function defaultConnections() {
  return {
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    activeUser: null,
    users: [],
    broker: {
      provider: 'none', // 'none' | 'alpaca_paper' | 'binance_testnet'
      apiKey: '',
      apiSecret: '',
      mirrorOrders: false,
      connected: false,
      lastCheckedAt: null,
      lastError: null,
      accountSummary: null,
    },
    webhook: {
      token: genToken(),
      enabled: true,
      receivedCount: 0,
      lastReceivedAt: null,
    },
  };
}

class ConnectionsStore {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
        const def = defaultConnections();
        return {
          ...def,
          ...raw,
          googleClientId: raw.googleClientId || process.env.GOOGLE_CLIENT_ID || '',
          broker: { ...def.broker, ...(raw.broker || {}) },
          webhook: { ...def.webhook, ...(raw.webhook || {}) },
          users: Array.isArray(raw.users) ? raw.users : [],
        };
      }
    } catch (err) {
      console.warn('[Connections] Failed to load, resetting:', err.message);
    }
    return defaultConnections();
  }

  save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.warn('[Connections] Failed to save:', err.message);
    }
  }

  setGoogleClientId(clientId) {
    this.data.googleClientId = String(clientId || '').trim();
    this.save();
    return this.getPublic();
  }

  upsertUser(user) {
    const clean = {
      id: String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64),
      provider: user.provider === 'google' ? 'google' : 'local',
      email: String(user.email || '').trim().toLowerCase(),
      name: String(user.name || user.email || 'Trader').trim(),
      picture: String(user.picture || ''),
      signedInAt: Date.now(),
    };
    const idx = this.data.users.findIndex((u) => u.id === clean.id);
    if (idx >= 0) this.data.users[idx] = clean;
    else this.data.users.unshift(clean);
    this.data.users = this.data.users.slice(0, 10);
    this.data.activeUser = clean;
    this.save();
    return clean;
  }

  async verifyGoogleIdToken(credential) {
    if (!credential || typeof credential !== 'string') {
      return { ok: false, error: 'Missing Google ID token credential.' };
    }
    try {
      const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
      const res = await fetch(url);
      const info = await res.json();
      if (!res.ok || !info.sub || !info.email) {
        return { ok: false, error: info.error_description || 'Invalid Google ID token.' };
      }
      if (this.data.googleClientId && info.aud && info.aud !== this.data.googleClientId) {
        return { ok: false, error: 'Google token audience does not match configured Client ID.' };
      }
      const user = this.upsertUser({
        id: `google_${info.sub}`,
        provider: 'google',
        email: info.email,
        name: info.name || info.email.split('@')[0],
        picture: info.picture || '',
      });
      return { ok: true, user, connections: this.getPublic() };
    } catch (err) {
      return { ok: false, error: `Google verification failed: ${err.message}` };
    }
  }

  signInLocalProfile({ email, name }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim() || (cleanEmail ? cleanEmail.split('@')[0] : 'Local Trader');
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { ok: false, error: 'Please enter a valid email address.' };
    }
    const id = `local_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 16)}`;
    const user = this.upsertUser({
      id,
      provider: 'local',
      email: cleanEmail,
      name: cleanName,
      picture: '',
    });
    return { ok: true, user, connections: this.getPublic() };
  }

  signOut() {
    this.data.activeUser = null;
    this.save();
    return this.getPublic();
  }

  updateBrokerConfig(patch = {}) {
    const b = this.data.broker;
    if (patch.provider && ['none', 'alpaca_paper', 'binance_testnet'].includes(patch.provider)) {
      if (patch.provider !== b.provider) {
        b.connected = false;
        b.accountSummary = null;
        b.lastError = null;
      }
      b.provider = patch.provider;
    }
    if (typeof patch.apiKey === 'string' && patch.apiKey.trim() !== '') {
      b.apiKey = patch.apiKey.trim();
    }
    if (typeof patch.apiSecret === 'string' && patch.apiSecret.trim() !== '') {
      b.apiSecret = patch.apiSecret.trim();
    }
    if (typeof patch.mirrorOrders === 'boolean') {
      b.mirrorOrders = patch.mirrorOrders;
    }
    if (patch.clearKeys) {
      b.apiKey = '';
      b.apiSecret = '';
      b.connected = false;
      b.mirrorOrders = false;
      b.accountSummary = null;
      b.lastError = null;
    }
    if (b.provider === 'none') {
      b.connected = false;
      b.mirrorOrders = false;
      b.accountSummary = null;
    }
    this.save();
    return this.getPublic();
  }

  setBrokerStatus({ connected, accountSummary = null, lastError = null }) {
    this.data.broker.connected = Boolean(connected);
    this.data.broker.lastCheckedAt = Date.now();
    this.data.broker.accountSummary = accountSummary;
    this.data.broker.lastError = lastError;
    this.save();
    return this.getPublic();
  }

  regenerateWebhookToken() {
    this.data.webhook.token = genToken();
    this.save();
    return this.getPublic();
  }

  recordWebhookHit() {
    this.data.webhook.receivedCount = (this.data.webhook.receivedCount || 0) + 1;
    this.data.webhook.lastReceivedAt = Date.now();
    this.save();
  }

  getRawBroker() {
    return this.data.broker;
  }

  getPublic() {
    const b = this.data.broker;
    return {
      googleClientId: this.data.googleClientId || '',
      activeUser: this.data.activeUser,
      users: this.data.users,
      broker: {
        provider: b.provider,
        apiKeyMasked: maskKey(b.apiKey),
        hasApiKey: Boolean(b.apiKey),
        hasApiSecret: Boolean(b.apiSecret),
        mirrorOrders: Boolean(b.mirrorOrders),
        connected: Boolean(b.connected),
        lastCheckedAt: b.lastCheckedAt,
        lastError: b.lastError,
        accountSummary: b.accountSummary,
      },
      webhook: {
        token: this.data.webhook.token,
        enabled: Boolean(this.data.webhook.enabled),
        receivedCount: this.data.webhook.receivedCount || 0,
        lastReceivedAt: this.data.webhook.lastReceivedAt || null,
      },
    };
  }
}

export const connectionsStore = new ConnectionsStore();
