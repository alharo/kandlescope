import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const ENV_GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();

function defaultAuth() {
  return {
    googleClientId: '',
    activeUser: null,
  };
}

class AuthStore {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(AUTH_FILE)) {
        const raw = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
        const activeUser = raw?.activeUser?.provider === 'google' ? raw.activeUser : null;
        return {
          googleClientId: typeof raw?.googleClientId === 'string' ? raw.googleClientId.trim() : '',
          activeUser,
        };
      }
    } catch (err) {
      console.warn('[Auth] Failed to load auth.json, initializing fresh:', err.message);
    }
    return defaultAuth();
  }

  save() {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(AUTH_FILE, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.warn('[Auth] Failed to save auth.json:', err.message);
    }
  }

  getEffectiveClientId() {
    return ENV_GOOGLE_CLIENT_ID || this.data.googleClientId || '';
  }

  getPublic() {
    return {
      googleClientId: this.getEffectiveClientId(),
      clientIdManagedByEnv: Boolean(ENV_GOOGLE_CLIENT_ID),
      activeUser: this.data.activeUser,
    };
  }

  setGoogleClientId(clientId) {
    if (ENV_GOOGLE_CLIENT_ID) {
      return {
        ok: false,
        error: 'Google Client ID is configured via server environment variable.',
      };
    }
    this.data.googleClientId = String(clientId || '').trim();
    this.save();
    return { ok: true, auth: this.getPublic() };
  }

  async verifyGoogleIdToken(credential) {
    if (!credential || typeof credential !== 'string') {
      return { ok: false, error: 'Missing Google ID token credential.' };
    }
    const expectedClientId = this.getEffectiveClientId();
    if (!expectedClientId) {
      return { ok: false, error: 'Google OAuth Client ID is not configured.' };
    }
    try {
      const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
      const res = await fetch(url);
      const info = await res.json();
      if (!res.ok || !info.sub || !info.email) {
        return { ok: false, error: info.error_description || 'Invalid Google ID token.' };
      }
      if (info.email_verified === 'false' || info.email_verified === false) {
        return { ok: false, error: 'Google account email is not verified.' };
      }
      if (info.aud !== expectedClientId) {
        return { ok: false, error: 'Google token audience does not match configured Client ID.' };
      }
      const user = {
        id: 'google_' + String(info.sub).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 56),
        provider: 'google',
        email: String(info.email).trim().toLowerCase(),
        name: String(info.name || info.email.split('@')[0]).trim(),
        picture: String(info.picture || ''),
        signedInAt: Date.now(),
      };
      this.data.activeUser = user;
      this.save();
      return { ok: true, user, auth: this.getPublic() };
    } catch (err) {
      return { ok: false, error: `Google verification failed: ${err.message}` };
    }
  }

  signOut() {
    this.data.activeUser = null;
    this.save();
    return this.getPublic();
  }
}

export const authStore = new AuthStore();
