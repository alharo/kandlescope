# KandleScope

Live TradingView Crypto Screener & Multi-Agent AI Paper Trading Studio.

**Live Demo:** https://kandlescope.pages.dev

## Features

- **Live Crypto Screener** — Scans TradingView crypto markets with live Binance 24h fallback and offline simulation fallback.
- **Multi-Agent Trading Pipeline** — Evaluates every pair across three open-source strategy architectures plus a self-learning ensemble:
  - **NostalgiaForInfinity X8** (Freqtrade multi-timeframe pullback & momentum confluence)
  - **TradingAgents 5-Stage** (Analysts → Bull/Bear Debate → Risk Gate → Fund Manager)
  - **Jesse Trend + ATR Trail** (ADX breakout + EMA ribbon + dynamic ATR trailing stop)
  - **Adaptive Meta-Agent** (Self-learned weighted ensemble)
- **Paper Trading Engine** — Automated and manual LONG/SHORT execution, dynamic trailing stops, MFE/MAE tracking, and broker paper sync (Alpaca Paper & Binance Testnet).
- **Self-Learning Lab** — Performance attribution by RSI/ADX regime, walk-forward simulation, and generational parameter optimization.
- **TradingView Alert Webhook Bridge** — Trigger paper orders or closes directly from TradingView Pine Script alerts.
- **Per-Browser Isolated State** — On Cloudflare Pages, each visitor gets an isolated session persisted in Cloudflare KV (`KANDLESCOPE_KV`).

## Architecture

- **Frontend:** React 18 + TypeScript + Vite (`src/`)
- **Local Backend:** Node.js HTTP server (`server/index.mjs`) with JSON file persistence in `server/data/` (gitignored)
- **Production Backend:** Cloudflare Pages Functions (`functions/api/[[path]].js`) backed by Cloudflare KV (`KANDLESCOPE_KV`), reusing the pure Web-standard engines in `server/engine/` and `server/services/`

## Local Development

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- API Server: `http://localhost:3001`

## Build

```bash
npm run build
```

## Deployment (Cloudflare Pages)

Configured via `wrangler.jsonc` with build command `npm run build`, output directory `dist`, and KV binding `KANDLESCOPE_KV`. Pushing to `main` automatically deploys to Cloudflare Pages.
