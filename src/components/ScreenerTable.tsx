import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from 'lucide-react';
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

interface ScreenerTableProps {
  data: ScreenerResponse | null;
  loading: boolean;
  query: ScreenerQuery;
  onChangeQuery: (patch: Partial<ScreenerQuery>) => void;
  onSelectCoin: (coin: ScreenerCoin) => void;
  onQuickTrade: (coin: ScreenerCoin, side: 'LONG' | 'SHORT') => void;
}

export function ScreenerTable({
  data,
  loading,
  query,
  onChangeQuery,
  onSelectCoin,
  onQuickTrade,
}: ScreenerTableProps) {
  const coins = data?.coins || [];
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
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '5px 10px',
          borderBottom: '1px solid var(--border)',
          flexShrink: 0,
        }}
      >
        <div className="filter-bar">
          <div style={{ position: 'relative' }}>
            <Search
              size={12}
              style={{ position: 'absolute', left: 7, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 24, width: 170 }}
              placeholder="Search symbol (BTC, SOL...)"
              value={query.search}
              onChange={(e) => onChangeQuery({ search: e.target.value, page: 1 })}
            />
          </div>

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

        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          {loading ? 'Loading TradingView...' : `${totalCount.toLocaleString('en-US')} crypto found`}
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="sortable" onClick={() => toggleSort('name')}>
                Pair / Exchange {renderSortIcon('name')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('close')}>
                Price {renderSortIcon('close')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('change')}>
                24h % {renderSortIcon('change')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('change|60')}>
                1h % {renderSortIcon('change|60')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('Value.Traded')}>
                Vol Traded {renderSortIcon('Value.Traded')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('RSI')}>
                RSI (14) {renderSortIcon('RSI')}
              </th>
              <th className="right sortable" onClick={() => toggleSort('ADX|60')}>
                ADX 1h {renderSortIcon('ADX|60')}
              </th>
              <th className="sortable" onClick={() => toggleSort('Recommend.All')}>
                TV Rating {renderSortIcon('Recommend.All')}
              </th>
              <th>AI Score &amp; Signal</th>
              <th className="right">Paper Trade</th>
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

              return (
                <tr key={c.ticker} className="clickable" onClick={() => onSelectCoin(c)}>
                  <td>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                      {c.name}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 6 }}>
                      {c.exchange}
                    </span>
                  </td>
                  <td className="right mono" style={{ fontWeight: 600 }}>
                    ${fmtPrice(c.close)}
                  </td>
                  <td className={`right mono ${c.change >= 0 ? 'pos' : 'neg'}`}>
                    {fmtPct(c.change)}
                  </td>
                  <td className={`right mono ${c.change1h >= 0 ? 'pos' : 'neg'}`}>
                    {fmtPct(c.change1h)}
                  </td>
                  <td className="right mono" style={{ color: 'var(--text-secondary)' }}>
                    {fmtCompactUsd(c.quoteVolume)}
                  </td>
                  <td className={`right mono ${rsiClass}`} style={{ fontWeight: rsiClass ? 700 : 500 }}>
                    {c.rsi.toFixed(1)}
                  </td>
                  <td className="right mono" style={{ color: c.adx1h >= 25 ? 'var(--cyan)' : 'var(--text-secondary)' }}>
                    {c.adx1h.toFixed(1)}
                  </td>
                  <td>
                    <span className={`badge ${ratingBadge}`}>
                      {fmtRatingLabel(c.ratingLabel)} ({c.recommendAll.toFixed(2)})
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className={`badge ${sigBadge}`}>
                        {sig} · {c.agent?.agentScore ?? 50}
                      </span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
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
