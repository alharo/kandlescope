import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Flame, Search, SlidersHorizontal, Star } from 'lucide-react';
import { ScreenerCoin, ScreenerResponse } from '../types/trading';
import { fmtCompactUsd, fmtPct, fmtPrice, fmtRatingLabel, fmtStrategyShort } from '../utils/format';

export interface ScreenerQuery {
  search: string;
  exchange: string;
  quote: string;
  rating: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  page: number;
  limit: number;
}

type AiQuickFilter = 'ALL' | 'APPROVED' | 'LONG' | 'SHORT' | 'WATCHLIST';

interface ScreenerTableProps {
  data: ScreenerResponse | null;
  loading: boolean;
  query: ScreenerQuery;
  onChangeQuery: (patch: Partial<ScreenerQuery>) => void;
  onSelectCoin: (coin: ScreenerCoin) => void;
  onQuickTrade: (coin: ScreenerCoin, side: 'LONG' | 'SHORT') => void;
}

function loadWatchlist(): string[] {
  try {
    const raw = localStorage.getItem('ks_watchlist');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function ScreenerTable({
  data,
  loading,
  query,
  onChangeQuery,
  onSelectCoin,
  onQuickTrade,
}: ScreenerTableProps) {
  const [aiFilter, setAiFilter] = useState<AiQuickFilter>('ALL');
  const [watchlist, setWatchlist] = useState<string[]>(loadWatchlist);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const toggleWatch = (ticker: string) => {
    setWatchlist((prev) => {
      const next = prev.includes(ticker) ? prev.filter((t) => t !== ticker) : [...prev, ticker];
      try {
        localStorage.setItem('ks_watchlist', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const rawCoins = data?.coins || [];
  const approvedCount = rawCoins.filter((c) => c.agent?.approved).length;
  const longCount = rawCoins.filter((c) => c.agent?.signal === 'LONG').length;
  const shortCount = rawCoins.filter((c) => c.agent?.signal === 'SHORT').length;
  const watchCount = rawCoins.filter((c) => watchlist.includes(c.ticker)).length;

  const coins = rawCoins.filter((c) => {
    if (aiFilter === 'APPROVED') return Boolean(c.agent?.approved);
    if (aiFilter === 'LONG') return c.agent?.signal === 'LONG';
    if (aiFilter === 'SHORT') return c.agent?.signal === 'SHORT';
    if (aiFilter === 'WATCHLIST') return watchlist.includes(c.ticker);
    return true;
  });

  const totalCount = data?.totalCount || 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / query.limit));
  const startIdx = totalCount === 0 ? 0 : (query.page - 1) * query.limit + 1;
  const endIdx = Math.min(totalCount, query.page * query.limit);

  const toggleSort = (col: string) => {
    if (query.sortBy === col) {
      onChangeQuery({ sortOrder: query.sortOrder === 'desc' ? 'asc' : 'desc', page: 1 });
    } else {
      onChangeQuery({ sortBy: col, sortOrder: 'desc', page: 1 });
    }
  };

  const renderSortIcon = (col: string) => {
    if (query.sortBy !== col) return null;
    return query.sortOrder === 'desc' ? (
      <ArrowDown size={10} style={{ verticalAlign: '-1px', marginLeft: 2 }} />
    ) : (
      <ArrowUp size={10} style={{ verticalAlign: '-1px', marginLeft: 2 }} />
    );
  };

  return (
    <div className="workspace-content">
      <div className="screener-toolbar">
        <div className="screener-search-row">
          <div className="screener-search-wrap">
            <Search
              size={12}
              style={{ position: 'absolute', left: 7, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              className="input screener-search-input"
              placeholder="Search symbol (BTC, SOL...)"
              value={query.search}
              onChange={(e) => onChangeQuery({ search: e.target.value, page: 1 })}
            />
          </div>

          <button
            type="button"
            className={`btn btn-sm screener-filter-toggle ${filtersOpen ? 'btn-primary' : ''}`}
            aria-expanded={filtersOpen}
            aria-label="Toggle screener filters"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal size={11} />
            Filters
          </button>

          <span className="mono screener-count-label">
            {loading ? 'Loading...' : `${totalCount.toLocaleString('en-US')} crypto`}
          </span>
        </div>

        <div className={`screener-selects ${filtersOpen ? 'open' : ''}`}>
          <select
            className="select"
            aria-label="Filter Exchange"
            value={query.exchange}
            onChange={(e) => onChangeQuery({ exchange: e.target.value, page: 1 })}
          >
            <option value="ALL">All Exchanges</option>
            <option value="BINANCE">Binance</option>
            <option value="BYBIT">Bybit</option>
            <option value="OKX">OKX</option>
            <option value="COINBASE">Coinbase</option>
            <option value="KUCOIN">KuCoin</option>
          </select>

          <select
            className="select"
            aria-label="Filter Quote Currency"
            value={query.quote}
            onChange={(e) => onChangeQuery({ quote: e.target.value, page: 1 })}
          >
            <option value="ALL">All Pairs</option>
            <option value="USDT">USDT</option>
            <option value="USD">USD</option>
            <option value="BTC">BTC</option>
          </select>

          <select
            className="select"
            aria-label="Filter TradingView Rating"
            value={query.rating}
            onChange={(e) => onChangeQuery({ rating: e.target.value, page: 1 })}
          >
            <option value="ALL">All TV Ratings</option>
            <option value="STRONG_BUY">Strong Buy</option>
            <option value="BUY">Buy</option>
            <option value="NEUTRAL">Neutral</option>
            <option value="SELL">Sell</option>
            <option value="STRONG_SELL">Strong Sell</option>
          </select>
        </div>

        <div className="quick-filter-pills" role="group" aria-label="AI Signal Filters">
          <button
            type="button"
            className={`filter-pill ${aiFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setAiFilter('ALL')}
          >
            All ({rawCoins.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${aiFilter === 'APPROVED' ? 'active-amber' : ''}`}
            onClick={() => setAiFilter('APPROVED')}
            title="Only pairs that pass Risk Gate and are approved by AI agents"
          >
            <Flame size={10} /> AI Approved ({approvedCount})
          </button>
          <button
            type="button"
            className={`filter-pill ${aiFilter === 'LONG' ? 'active-bull' : ''}`}
            onClick={() => setAiFilter('LONG')}
          >
            LONG ({longCount})
          </button>
          <button
            type="button"
            className={`filter-pill ${aiFilter === 'SHORT' ? 'active-bear' : ''}`}
            onClick={() => setAiFilter('SHORT')}
          >
            SHORT ({shortCount})
          </button>
          <button
            type="button"
            className={`filter-pill ${aiFilter === 'WATCHLIST' ? 'active-amber' : ''}`}
            onClick={() => setAiFilter('WATCHLIST')}
          >
            <Star size={10} /> Watchlist ({watchCount})
          </button>
        </div>
      </div>

      <div className="table-wrap" tabIndex={0} role="region" aria-label="TradingView crypto screener">
        <table className="data-table">
          <thead>
            <tr>
              <th className="sortable" onClick={() => toggleSort('name')}>
                Pair <span className="col-desktop-only">/ Exchange</span> {renderSortIcon('name')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('close')}>
                Price {renderSortIcon('close')}
              </th>
              <th className="right sortable col-sm-hide" onClick={() => toggleSort('change')}>
                24h % {renderSortIcon('change')}
              </th>
              <th className="right sortable col-desktop-only" onClick={() => toggleSort('change|60')}>
                1h % {renderSortIcon('change|60')}
              </th>
              <th className="right sortable col-desktop-only" onClick={() => toggleSort('Value.Traded')}>
                Vol Traded {renderSortIcon('Value.Traded')}
              </th>
              <th className="right sortable col-desktop-only" onClick={() => toggleSort('RSI')}>
                RSI (14) {renderSortIcon('RSI')}
              </th>
              <th className="right sortable col-desktop-only" onClick={() => toggleSort('ADX|60')}>
                ADX 1h {renderSortIcon('ADX|60')}
              </th>
              <th className="sortable col-desktop-only" onClick={() => toggleSort('Recommend.All')}>
                TV Rating {renderSortIcon('Recommend.All')}
              </th>
              <th>AI <span className="col-desktop-only">Score &amp; </span>Signal</th>
              <th className="right">Trade</th>
            </tr>
          </thead>
          <tbody>
            {coins.length === 0 && (
              <tr>
                <td colSpan={10} className="empty-state">
                  {loading ? 'Scanning all crypto pairs from TradingView...' : 'No crypto matches the selected filters.'}
                </td>
              </tr>
            )}
            {coins.map((c) => {
              const ratingBadge =
                c.ratingLabel === 'STRONG_BUY' || c.ratingLabel === 'BUY'
                  ? 'badge-bull'
                  : c.ratingLabel === 'STRONG_SELL' || c.ratingLabel === 'SELL'
                  ? 'badge-bear'
                  : 'badge-neutral';
              const rsiClass = c.rsi >= 70 ? 'neg' : c.rsi <= 32 ? 'pos' : '';
              const sig = c.agent?.signal || 'HOLD';
              const sigBadge = sig === 'LONG' ? 'badge-bull' : sig === 'SHORT' ? 'badge-bear' : 'badge-neutral';
              const isWatched = watchlist.includes(c.ticker);

              return (
                <tr key={c.ticker} className="clickable" onClick={() => onSelectCoin(c)}>
                  <td>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <button
                        type="button"
                        className={`watch-star-btn ${isWatched ? 'watched' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWatch(c.ticker);
                        }}
                        title={isWatched ? 'Remove from Watchlist' : 'Add to Watchlist'}
                        aria-label={isWatched ? `Remove ${c.name} from watchlist` : `Add ${c.name} to watchlist`}
                      >
                        <Star size={11} fill={isWatched ? 'currentColor' : 'none'} />
                      </button>
                      <span className="mono" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                        {c.name}
                      </span>
                      <span className="col-desktop-only" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {c.exchange}
                      </span>
                    </div>
                  </td>
                  <td className="right mono" style={{ fontWeight: 600 }}>
                    <div>${fmtPrice(c.close)}</div>
                    <div className={`mobile-inline-sub mono ${c.change >= 0 ? 'pos' : 'neg'}`}>
                      {fmtPct(c.change)}
                    </div>
                  </td>
                  <td className={`right mono col-sm-hide ${c.change >= 0 ? 'pos' : 'neg'}`}>
                    {fmtPct(c.change)}
                  </td>
                  <td className={`right mono col-desktop-only ${c.change1h >= 0 ? 'pos' : 'neg'}`}>
                    {fmtPct(c.change1h)}
                  </td>
                  <td className="right mono col-desktop-only" style={{ color: 'var(--text-secondary)' }}>
                    {fmtCompactUsd(c.quoteVolume)}
                  </td>
                  <td className={`right mono col-desktop-only ${rsiClass}`} style={{ fontWeight: rsiClass ? 700 : 500 }}>
                    {c.rsi.toFixed(1)}
                  </td>
                  <td className="right mono col-desktop-only" style={{ color: c.adx1h >= 25 ? 'var(--cyan)' : 'var(--text-secondary)' }}>
                    {c.adx1h.toFixed(1)}
                  </td>
                  <td className="col-desktop-only">
                    <span className={`badge ${ratingBadge}`}>
                      {fmtRatingLabel(c.ratingLabel)} ({c.recommendAll.toFixed(2)})
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className={`badge ${sigBadge}`}>
                        {sig} · {c.agent?.agentScore ?? 50}
                      </span>
                      {c.agent?.approved && (
                        <span className="badge badge-cyan col-desktop-only" title="Passed all Risk Gate checks">
                          ✓ PASS
                        </span>
                      )}
                      <span className="col-desktop-only" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        {fmtStrategyShort(c.agent?.leadStrategy || '')}
                      </span>
                    </div>
                  </td>
                  <td className="right" onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button type="button" className="btn btn-sm btn-bull" onClick={() => onQuickTrade(c, 'LONG')}>
                        Long
                      </button>
                      <button type="button" className="btn btn-sm btn-bear" onClick={() => onQuickTrade(c, 'SHORT')}>
                        Short
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="pagination-bar">
        <span>
          Showing <strong className="mono">{startIdx.toLocaleString('en-US')}–{endIdx.toLocaleString('en-US')}</strong> of{' '}
          <strong className="mono">{totalCount.toLocaleString('en-US')}</strong> crypto pairs
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={query.page <= 1}
            onClick={() => onChangeQuery({ page: query.page - 1 })}
          >
            <ChevronLeft size={12} /> Prev
          </button>
          <span className="mono" style={{ padding: '0 6px' }}>
            {query.page} / {totalPages.toLocaleString('en-US')}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            disabled={query.page >= totalPages}
            onClick={() => onChangeQuery({ page: query.page + 1 })}
          >
            Next <ChevronRight size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}
