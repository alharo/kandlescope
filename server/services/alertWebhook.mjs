export function defaultAlertConfig() {
  return {
    enabled: false,
    channel: 'discord', // 'discord' | 'telegram' | 'webhook'
    webhookUrl: '',
    telegramBotToken: '',
    telegramChatId: '',
    minConviction: 65,
    notifyOnOpen: true,
    notifyOnClose: true,
    lastSentAt: null,
    lastStatus: null,
    sentCount: 0,
  };
}

export function normalizeAlertConfig(raw) {
  const base = defaultAlertConfig();
  if (!raw || typeof raw !== 'object') return base;
  const channel =
    raw.channel === 'telegram' || raw.channel === 'webhook' ? raw.channel : 'discord';
  const minConviction = Math.max(
    40,
    Math.min(95, Number.isFinite(Number(raw.minConviction)) ? Number(raw.minConviction) : 65)
  );
  return {
    enabled: Boolean(raw.enabled),
    channel,
    webhookUrl: typeof raw.webhookUrl === 'string' ? raw.webhookUrl.trim() : '',
    telegramBotToken: typeof raw.telegramBotToken === 'string' ? raw.telegramBotToken.trim() : '',
    telegramChatId: typeof raw.telegramChatId === 'string' ? raw.telegramChatId.trim() : '',
    minConviction,
    notifyOnOpen: raw.notifyOnOpen !== false,
    notifyOnClose: raw.notifyOnClose !== false,
    lastSentAt: typeof raw.lastSentAt === 'number' ? raw.lastSentAt : null,
    lastStatus: typeof raw.lastStatus === 'string' ? raw.lastStatus : null,
    sentCount: Number.isFinite(Number(raw.sentCount)) ? Number(raw.sentCount) : 0,
  };
}

function isPrivateOrBlockedHost(hostname) {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost')
  ) {
    return true;
  }
  // Block IPv4 loopback, RFC1918, link-local, CGNAT
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

export function validateWebhookUrl(urlStr, channel) {
  if (!urlStr) return { ok: false, error: 'Webhook URL is required.' };
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { ok: false, error: 'Invalid webhook URL format.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Webhook URL must use HTTPS.' };
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: 'Private or local network webhook URLs are not allowed.' };
  }
  if (channel === 'discord') {
    const allowedDiscord =
      parsed.hostname === 'discord.com' ||
      parsed.hostname === 'discordapp.com' ||
      parsed.hostname === 'ptb.discord.com' ||
      parsed.hostname === 'canary.discord.com';
    if (!allowedDiscord || !parsed.pathname.startsWith('/api/webhooks/')) {
      return {
        ok: false,
        error: 'Discord webhook must start with https://discord.com/api/webhooks/...',
      };
    }
  }
  return { ok: true };
}

function maskUrl(urlStr) {
  if (!urlStr) return '';
  try {
    const u = new URL(urlStr);
    const tail = u.pathname.length > 10 ? `...${u.pathname.slice(-6)}` : u.pathname;
    return `${u.origin}${u.pathname.slice(0, 16)}${tail}`;
  } catch {
    return '***';
  }
}

export function formatPublicAlertConfig(raw, walletState) {
  const cfg = normalizeAlertConfig(raw);
  const unlocked = Boolean(walletState?.entitlements?.webhookAlertsEnabled);
  return {
    unlocked,
    enabled: cfg.enabled,
    channel: cfg.channel,
    hasWebhookUrl: Boolean(cfg.webhookUrl),
    webhookUrlPreview: maskUrl(cfg.webhookUrl),
    hasTelegramToken: Boolean(cfg.telegramBotToken),
    telegramChatId: cfg.telegramChatId,
    minConviction: cfg.minConviction,
    notifyOnOpen: cfg.notifyOnOpen,
    notifyOnClose: cfg.notifyOnClose,
    lastSentAt: cfg.lastSentAt,
    lastStatus: cfg.lastStatus,
    sentCount: cfg.sentCount,
  };
}

export function applyAlertConfigPatch(existingRaw, patch) {
  const curr = normalizeAlertConfig(existingRaw);
  const next = { ...curr };

  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (patch.channel === 'discord' || patch.channel === 'telegram' || patch.channel === 'webhook') {
    next.channel = patch.channel;
  }
  if (typeof patch.webhookUrl === 'string' && patch.webhookUrl.trim()) {
    next.webhookUrl = patch.webhookUrl.trim();
  }
  if (typeof patch.telegramBotToken === 'string' && patch.telegramBotToken.trim()) {
    next.telegramBotToken = patch.telegramBotToken.trim();
  }
  if (typeof patch.telegramChatId === 'string') {
    next.telegramChatId = patch.telegramChatId.trim();
  }
  if (patch.minConviction !== undefined) {
    const val = Number(patch.minConviction);
    if (Number.isFinite(val)) next.minConviction = Math.max(40, Math.min(95, Math.round(val)));
  }
  if (typeof patch.notifyOnOpen === 'boolean') next.notifyOnOpen = patch.notifyOnOpen;
  if (typeof patch.notifyOnClose === 'boolean') next.notifyOnClose = patch.notifyOnClose;

  if (next.enabled || (typeof patch.webhookUrl === 'string' && patch.webhookUrl.trim())) {
    if (next.channel === 'discord' || next.channel === 'webhook') {
      if (next.webhookUrl) {
        const check = validateWebhookUrl(next.webhookUrl, next.channel);
        if (!check.ok) return { ok: false, error: check.error };
      } else if (next.enabled) {
        return { ok: false, error: 'Please provide a valid HTTPS webhook URL before enabling alerts.' };
      }
    } else if (next.channel === 'telegram' && next.enabled) {
      if (!next.telegramBotToken || !next.telegramChatId) {
        return {
          ok: false,
          error: 'Please provide both Telegram Bot Token and Chat ID before enabling alerts.',
        };
      }
    }
  }

  return { ok: true, config: next };
}

export function checkQuantAlertAccess(walletState) {
  if (walletState?.gateMode === 'off' || walletState?.entitlements?.webhookAlertsEnabled) {
    return { ok: true };
  }
  const quantMin = walletState?.quantMin ?? 50000;
  const symbol = walletState?.tokenSymbol || 'KANDLE';
  return {
    ok: false,
    status: 403,
    code: 'TOKEN_GATE_REQUIRED',
    requiredTier: 'quant',
    error: `Real-time Signal Alerts require QUANT tier (hold >= ${quantMin.toLocaleString('en-US')} $${symbol}).`,
  };
}

function buildPayload(channel, event) {
  const isLong = event.side === 'LONG';
  const isTest = event.kind === 'TEST';
  const isClose = event.kind === 'CLOSE';

  const title = isTest
    ? 'KandleScope QUANT Alert Test'
    : isClose
    ? `Closed ${event.side} ${event.ticker} (${event.pnl >= 0 ? '+' : ''}$${Number(event.pnl || 0).toFixed(2)})`
    : `New ${event.side} Signal · ${event.ticker}`;

  const lines = [
    event.strategy ? `Strategy: ${event.strategy}` : null,
    event.price != null ? `Price: $${event.price}` : null,
    event.conviction != null ? `Conviction: ${event.conviction}%` : null,
    event.stopLoss != null ? `Stop Loss: $${Number(event.stopLoss).toFixed(4)}` : null,
    event.takeProfit != null ? `Take Profit: $${Number(event.takeProfit).toFixed(4)}` : null,
    event.exitReason ? `Reason: ${event.exitReason}` : null,
    event.reason ? `Notes: ${event.reason}` : null,
  ].filter(Boolean);

  if (channel === 'discord') {
    const color = isTest
      ? 0x06b6d4
      : isClose
      ? event.pnl >= 0
        ? 0x10b981
        : 0xef4444
      : isLong
      ? 0x10b981
      : 0xf59e0b;
    return {
      username: 'KandleScope QUANT',
      embeds: [
        {
          title,
          description: lines.join('\n'),
          color,
          footer: { text: 'KandleScope AI Paper Studio · $KANDLE QUANT Alerts' },
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  if (channel === 'telegram') {
    return {
      text: `*${title}*\n${lines.join('\n')}\n_KandleScope $KANDLE QUANT Alert_`,
      parse_mode: 'Markdown',
    };
  }

  return {
    source: 'kandlescope',
    tier: 'quant',
    title,
    event,
    timestamp: new Date().toISOString(),
  };
}

export async function dispatchAlertNotification(rawConfig, event) {
  const cfg = normalizeAlertConfig(rawConfig);
  const payload = buildPayload(cfg.channel, event);

  let targetUrl = '';
  let body = payload;

  if (cfg.channel === 'telegram') {
    if (!cfg.telegramBotToken || !cfg.telegramChatId) {
      return { ok: false, error: 'Telegram Bot Token or Chat ID is missing.' };
    }
    targetUrl = `https://api.telegram.org/bot${encodeURIComponent(cfg.telegramBotToken)}/sendMessage`;
    body = { chat_id: cfg.telegramChatId, ...payload };
  } else {
    const check = validateWebhookUrl(cfg.webhookUrl, cfg.channel);
    if (!check.ok) return check;
    targetUrl = cfg.webhookUrl;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Webhook returned HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`,
      };
    }
    return { ok: true, status: `Delivered (HTTP ${res.status})` };
  } catch (err) {
    return { ok: false, error: `Alert delivery failed: ${err.message}` };
  } finally {
    clearTimeout(timeout);
  }
}
