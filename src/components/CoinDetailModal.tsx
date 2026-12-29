import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Lock, Newspaper, Share2, Sparkles, X, TrendingUp, TrendingDown } from 'lucide-react';
import { PulseSentimentResponse, ScreenerCoin, WalletState } from '../types/trading';
import { fmtCompactUsd, fmtPct, fmtPrice, fmtRatingLabel, fmtStrategyShort, fmtUsd, toEnglishText } from '../utils/format';
import { shareSignalCard } from '../utils/shareCard';

interface CoinDetailModalProps {
  coin: ScreenerCoin | null;
  wallet: WalletState | null;
  onClose: () => void;
  onPlaceOrder: (coin: ScreenerCoin, side: 'LONG' | 'SHORT', allocationUsd: number) => void;
  onOpenWallet: (highlight?: string) => void;
  onNotify?: (msg: string) => void;
}

export function CoinDetailModal({ coin, wallet, onClose, onPlaceOrder, onOpenWallet, onNotify }: CoinDetailModalProps) {
  const widgetRef = useRef<HTMLDivElement>(null);
  const [allocation, setAllocation] = useState(5000);
  const [sentiment, setSentiment] = useState<PulseSentimentResponse | null>(null);
  const [loadingSentiment, setLoadingSentiment] = useState(false);

  const pulseUnlocked = Boolean(wallet?.entitlements?.pulseScopeSentimentEnabled);

  useEffect(() => {
    if (!coin || !pulseUnlocked) {
      setSentiment(null);
      return;
    }
    let cancelled = false;
    setLoadingSentiment(true);
    fetch(`/api/sentiment?symbol=${encodeURIComponent(coin.ticker)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.ok) setSentiment(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingSentiment(false);
      });
    return () => {
      cancelled = true;
    };
  }, [coin?.ticker, pulseUnlocked]);

  useEffect(() => {
    if (!coin || !widgetRef.current) return;
    const container = widgetRef.current;
    container.innerHTML = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'tradingview-widget-container__widget';
    wrapper.style.height = '100%';
    wrapper.style.width = '100%';
    container.appendChild(wrapper);

    const script = document.createElement('script');
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.async = true;
    script.type = 'text/javascript';
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: coin.ticker,
      interval: '60',
      timezone: 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      backgroundColor: 'rgba(10, 14, 21, 1)',
      gridColor: 'rgba(31, 42, 60, 0.4)',
      hide_top_toolbar: false,
      hide_legend: false,
      allow_symbol_change: false,
      save_image: false,
      support_host: 'https://www.tradingview.com',
    });
    container.appendChild(script);

    return () => {
      container.innerHTML = '';
    };
  }, [coin?.ticker]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!coin) return null;
  const ev = coin.agent;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={`${coin.name} details`}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="panel-title" style={{ fontSize: 15 }}>
              {coin.name}
              <span className="badge badge-cyan">{coin.exchange}</span>
              <span className={`badge ${coin.change >= 0 ? 'badge-bull' : 'badge-bear'}`}>
                {fmtPct(coin.change)}
              </span>
            </h2>
            <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>
              ${fmtPrice(coin.close)}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Vol: {fmtCompactUsd(coin.quoteVolume)} · {fmtRatingLabel(coin.ratingLabel)}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {ev && (
              <button
                type="button"
                className="btn btn-sm"
                title="Download & copy shareable AI Signal Card PNG"
                onClick={async () => {
                  try {
                    const mode = await shareSignalCard(ev);
                    onNotify?.(
                      mode === 'copied'
                        ? `${coin.name} Signal Card downloaded & copied to clipboard!`
                        : `${coin.name} Signal Card PNG downloaded!`
                    );
                  } catch {
                    onNotify?.('Failed to generate Signal Card.');
                  }
                }}
              >
                <Share2 size={11} /> Share Card
              </button>
            )}
            <a
              href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(coin.ticker)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-primary"
              style={{ textDecoration: 'none' }}
            >
              Trade on TradingView <ExternalLink size={11} />
            </a>
            <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close modal">
              <X size={13} /> Close
            </button>
          </div>
        </div>

        <div style={{ padding: 12 }}>
          <div className="modal-grid">
            <div className="tv-chart-box" style={{ borderRadius: 9, overflow: 'hidden', border: '1px solid var(--border)', background: '#0a0e15' }}>
              <div ref={widgetRef} className="tradingview-widget-container tv-chart-inner" style={{ width: '100%' }} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="debate-box" style={{ overflow: 'visible' }}>
                <div style={{ fontWeight: 700, fontSize: 11.5 }}>TradingView Multi-Timeframe Matrix</div>
                <div className="mtf-grid">
                  {[
                    { tf: '5m', chg: coin.change5m, rsi: coin.rsi5m },
                    { tf: '15m', chg: coin.change15m, rsi: coin.rsi15m },
                    { tf: '1h', chg: coin.change1h, rsi: coin.rsi1h },
                    { tf: '4h', chg: coin.change4h, rsi: coin.rsi4h },
                    { tf: '1D', chg: coin.change, rsi: coin.rsi },
                  ].map((m) => (
                    <div key={m.tf} className="mtf-box">
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>{m.tf}</div>
                      <div className={`mono ${m.chg >= 0 ? 'pos' : 'neg'}`} style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}>
                        {fmtPct(m.chg)}
                      </div>
                      <div className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>
                        RSI {m.rsi.toFixed(0)}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mono" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5, marginTop: 6, fontSize: 10.5, color: 'var(--text-secondary)' }}>
                  <div>EMA20: <strong>${fmtPrice(coin.ema20)}</strong></div>
                  <div>EMA50: <strong>${fmtPrice(coin.ema50)}</strong></div>
                  <div>ADX 1h: <strong>{coin.adx1h.toFixed(1)}</strong></div>
                  <div>ATR: <strong>${fmtPrice(coin.atr)}</strong></div>
                  <div>Vol D: <strong>{coin.volatilityD.toFixed(1)}%</strong></div>
                  <div>Rec: <strong>{coin.recommendAll.toFixed(2)}</strong></div>
                </div>
              </div>

              {ev && (
                <div className="debate-box" style={{ overflow: 'visible' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontWeight: 700, fontSize: 11.5 }}>Multi-Agent Analysis</span>
                    <span className={`badge ${ev.signal === 'LONG' ? 'badge-bull' : ev.signal === 'SHORT' ? 'badge-bear' : 'badge-neutral'}`}>
                      {ev.verdict.replace('_', ' ')} ({ev.conviction}%)
                    </span>
                  </div>
                  <p style={{ margin: '0 0 6px', fontSize: 11, color: 'var(--text-secondary)' }}>{toEnglishText(ev.verdictReason)}</p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 10.5 }}>
                    <div>
                      <strong className="pos">Bull ({ev.debate.bullScore})</strong>
                      <ul className="arg-list" style={{ marginTop: 2 }}>
                        {ev.debate.bullArgs.slice(0, 2).map((x, i) => <li key={i}>{toEnglishText(x)}</li>)}
                      </ul>
                    </div>
                    <div>
                      <strong className="neg">Bear ({ev.debate.bearScore})</strong>
                      <ul className="arg-list" style={{ marginTop: 2 }}>
                        {ev.debate.bearArgs.slice(0, 2).map((x, i) => <li key={i}>{toEnglishText(x)}</li>)}
                      </ul>
                    </div>
                  </div>
                  <div className="mono" style={{ marginTop: 6, fontSize: 10.5, color: 'var(--text-muted)' }}>
                    Lead: {fmtStrategyShort(ev.leadStrategy)} · SL {ev.trader.slPct}% · TP {ev.trader.tpPct}% · R:R {ev.trader.rrRatio}x
                  </div>
                </div>
              )}

              <div className="debate-box" style={{ overflow: 'visible' }}>
                <div style={{ fontWeight: 700, fontSize: 11.5, marginBottom: 6 }}>Manual Paper Trade</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Allocation (USDT):</label>
                  <input
                    type="number"
                    className="input mono"
                    style={{ width: 110 }}
                    min={500}
                    max={50000}
                    step={500}
                    value={allocation}
                    onChange={(e) => setAllocation(Number(e.target.value) || 5000)}
                  />
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    ≈ {fmtUsd(allocation)}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-bull"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      onPlaceOrder(coin, 'LONG', allocation);
                      onClose();
                    }}
                  >
                    <TrendingUp size={13} /> Paper Buy (LONG)
                  </button>
                  <button
                    type="button"
                    className="btn btn-bear"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      onPlaceOrder(coin, 'SHORT', allocation);
                      onClose();
                    }}
                  >
                    <TrendingDown size={13} /> Paper Sell (SHORT)
                  </button>
                </div>
              </div>

              {/* PulseScope Live Sentiment (QUANT Tier) */}
              <div className="debate-box" style={{ overflow: 'visible' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 11.5 }}>
                    <Newspaper size={12} className="cyan" />
                    PulseScope Live Sentiment
                  </span>
                  {pulseUnlocked ? (
                    <span
                      className={`badge ${
                        sentiment?.label === 'BULLISH'
                          ? 'badge-bull'
                          : sentiment?.label === 'BEARISH'
                          ? 'badge-bear'
                          : 'badge-violet'
                      }`}
                    >
                      {loadingSentiment
                        ? 'Scanning...'
                        : sentiment
                        ? `${sentiment.label} (${sentiment.score >= 0 ? '+' : ''}${sentiment.score})`
                        : 'QUANT'}
                    </span>
                  ) : (
                    <span className="badge badge-neutral">
                      <Lock size={9} style={{ marginRight: 3 }} />
                      QUANT
                    </span>
                  )}
                </div>

                {!pulseUnlocked ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      Hold &gt;= {(wallet?.quantMin ?? 50000).toLocaleString('en-US')} ${wallet?.tokenSymbol || 'KANDLE'} for live multi-source crypto news sentiment.
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ flexShrink: 0 }}
                      onClick={() =>
                        onOpenWallet(
                          `Hold >= ${(wallet?.quantMin ?? 50000).toLocaleString('en-US')} $${wallet?.tokenSymbol || 'KANDLE'} to unlock PulseScope Live Sentiment.`
                        )
                      }
                    >
                      <Sparkles size={10} /> Unlock
                    </button>
                  </div>
                ) : loadingSentiment ? (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    Fetching live media mentions for {coin.name}...
                  </div>
                ) : sentiment && sentiment.headlines.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      {sentiment.counts.bullish} Bullish · {sentiment.counts.neutral} Neutral · {sentiment.counts.bearish} Bearish ({sentiment.counts.total} mentions)
                    </div>
                    {sentiment.headlines.slice(0, 4).map((h, i) => (
                      <a
                        key={`${h.title.slice(0, 20)}-${i}`}
                        href={h.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: 6,
                          fontSize: 10.5,
                          color: 'var(--text-secondary)',
                          textDecoration: 'none',
                          padding: '3px 0',
                          borderTop: i > 0 ? '1px solid rgba(148,163,184,0.1)' : undefined,
                        }}
                      >
                        <span style={{ lineHeight: 1.3 }}>{h.title}</span>
                        <span
                          className={`mono ${
                            h.sentiment === 'BULLISH' ? 'pos' : h.sentiment === 'BEARISH' ? 'neg' : ''
                          }`}
                          style={{ fontSize: 9.5, fontWeight: 700, flexShrink: 0 }}
                        >
                          {h.sentiment === 'BULLISH' ? '+BULL' : h.sentiment === 'BEARISH' ? '-BEAR' : 'NEU'}
                        </span>
                      </a>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    No recent headlines matched for {coin.name}.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
