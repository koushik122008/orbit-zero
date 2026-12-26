import React, { useMemo, useState } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { formatUpdatedTimestamp } from '../services/orbitCatalog.js';
import { ObjectInspector } from './ObjectInspector.jsx';

const PAGE_SIZE = 20;

function SortIcon({ active, direction }) {
  if (!active) return <ArrowUpDown size={12} strokeWidth={1.8} className="sort-icon" />;
  return direction === 'asc' ? (
    <ArrowUp size={12} strokeWidth={2.2} className="sort-icon is-active" />
  ) : (
    <ArrowDown size={12} strokeWidth={2.2} className="sort-icon is-active" />
  );
}

function formatSizeRange(minM, maxM) {
  if (!Number.isFinite(minM) || !Number.isFinite(maxM)) return '—';
  return `${Math.round(minM).toLocaleString('en-US')}–${Math.round(maxM).toLocaleString('en-US')} m`;
}

function formatAsteroidName(name) {
  const s = String(name ?? '').trim();
  const opens = (s.match(/\(/g) || []).length;
  const closes = (s.match(/\)/g) || []).length;
  if (opens > closes) return `${s})`;
  return s;
}

export default function AsteroidsPage({ feed, error }) {
  const [query, setQuery] = useState('');
  const [hazardousOnly, setHazardousOnly] = useState(false);
  const [sortKey, setSortKey] = useState('epochMs');
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [selectedNeo, setSelectedNeo] = useState(null);

  const items = feed?.items ?? [];
  const hazardousCount = items.filter((i) => i.isHazardous).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((neo) => {
      if (hazardousOnly && !neo.isHazardous) return false;
      if (!q) return true;
      return (
        neo.name.toLowerCase().includes(q) ||
        neo.id.includes(q) ||
        neo.approachDate.includes(q)
      );
    });
  }, [items, query, hazardousOnly]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'boolean') return (Number(av) - Number(bv)) * dir;
      if (typeof av === 'string') return av.localeCompare(bv) * dir;
      return (av - bv) * dir;
    });
    return list;
  }, [filtered, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = sorted.slice(startIdx, startIdx + PAGE_SIZE);

  const toggleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'isHazardous' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const columns = [
    { key: 'name', label: 'Name', align: 'left' },
    { key: 'epochMs', label: 'Close-approach date', align: 'left' },
    { key: 'missDistanceKm', label: 'Miss distance', align: 'right' },
    { key: 'sizeMaxM', label: 'Estimated size', align: 'right' },
    { key: 'isHazardous', label: 'Hazard flag', align: 'left' },
  ];

  const staleMessage =
    error ||
    (feed?.lastError
      ? `Latest refresh failed (${feed.lastError}). Showing cached data from ${formatUpdatedTimestamp(feed.fetchedAt)}.`
      : null);

  return (
    <section className="table-page view-fade" aria-labelledby="asteroids-page-title">
      <header className="table-page-header">
        <div className="table-page-title-wrap">
          <span className="page-emblem is-asteroid" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          <div>
            <h2 id="asteroids-page-title" className="table-page-title">
              Asteroids
            </h2>
            <p className="table-page-subtitle">
              NASA NeoWs near-Earth objects for the next 7 days
              {feed?.window ? ` (${feed.window.startDate} to ${feed.window.endDate})` : ''}
            </p>
          </div>
        </div>

        <div className="table-meta-pill">
          <strong>{items.length}</strong> NEOs
          <span className="meta-sep">|</span>
          <span className={hazardousCount > 0 ? 'text-hazard' : ''}>
            {hazardousCount} hazardous
          </span>
          <span className="meta-sep">|</span>
          <span>Updated {formatUpdatedTimestamp(feed?.fetchedAt)}</span>
        </div>
      </header>

      {staleMessage && (
        <div className="feed-banner is-warning" role="alert">
          <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
          <span>{staleMessage}</span>
        </div>
      )}

      <div className="table-toolbar">
        <label className="search-box">
          <Search size={14} strokeWidth={1.9} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search asteroids by name or date…"
            aria-label="Search asteroids"
          />
        </label>

        <div className="filter-chips">
          <button
            type="button"
            className={`filter-chip ${hazardousOnly ? 'is-active is-hazard' : ''}`}
            onClick={() => {
              setHazardousOnly((prev) => !prev);
              setPage(1);
            }}
            aria-pressed={hazardousOnly}
          >
            Hazardous only ({hazardousCount})
          </button>
        </div>
      </div>

      <div className="table-card">
        <div className="data-table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col.key} className={col.align === 'right' ? 'is-right' : ''}>
                    <button
                      type="button"
                      className={`sort-btn ${col.align === 'right' ? 'is-right' : ''}`}
                      onClick={() => toggleSort(col.key)}
                    >
                      <span>{col.label}</span>
                      <SortIcon active={sortKey === col.key} direction={sortDir} />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!feed && !error ? (
                <tr>
                  <td colSpan={5} className="table-empty-cell">
                    Loading cached NASA NeoWs feed…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="table-empty-cell">
                    No matching near-Earth objects in the cached window.
                  </td>
                </tr>
              ) : (
                pageRows.map((neo) => {
                  const displayName = formatAsteroidName(neo.name);
                  const isRowSelected = selectedNeo?.id === neo.id;
                  const openNeo = () =>
                    setSelectedNeo({
                      id: neo.id,
                      name: displayName,
                      type: 'asteroid',
                      typeLabel: 'Asteroid',
                      approachDate: neo.approachDateFull || neo.approachDate,
                      missDistanceText: Number.isFinite(neo.missDistanceKm)
                        ? `${Math.round(neo.missDistanceKm).toLocaleString('en-US')} km${
                            Number.isFinite(neo.missDistanceLunar)
                              ? ` (${neo.missDistanceLunar.toFixed(1)} LD)`
                              : ''
                          }`
                        : '—',
                      sizeText: formatSizeRange(neo.sizeMinM, neo.sizeMaxM),
                      speedText: Number.isFinite(neo.relativeVelocityKmS)
                        ? `${neo.relativeVelocityKmS.toFixed(2)} km/s`
                        : '—',
                      isHazardous: Boolean(neo.isHazardous),
                    });

                  return (
                    <tr
                      key={neo.id}
                      className={`is-clickable ${isRowSelected ? 'is-row-selected' : ''}`}
                      tabIndex={0}
                      onClick={openNeo}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openNeo();
                        }
                      }}
                    >
                      <td className="cell-name">{displayName}</td>
                      <td className="is-mono">{neo.approachDateFull || neo.approachDate}</td>
                      <td className="is-right is-mono">
                        {Number.isFinite(neo.missDistanceKm) ? (
                          <>
                            {Math.round(neo.missDistanceKm).toLocaleString('en-US')} km
                            {Number.isFinite(neo.missDistanceLunar) && (
                              <span className="cell-sub">
                                {neo.missDistanceLunar.toFixed(1)} LD
                              </span>
                            )}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="is-right is-mono">
                        {formatSizeRange(neo.sizeMinM, neo.sizeMaxM)}
                      </td>
                      <td>
                        <span
                          className={`hazard-pill ${
                            neo.isHazardous ? 'is-hazardous' : 'is-standard'
                          }`}
                        >
                          {neo.isHazardous ? 'Hazardous' : 'Standard'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer className="table-pagination">
          <span className="pagination-info">
            {sorted.length === 0
              ? '0 results'
              : `Showing ${startIdx + 1}–${Math.min(
                  startIdx + PAGE_SIZE,
                  sorted.length,
                )} of ${sorted.length}`}
          </span>

          <div className="pagination-controls">
            <button
              type="button"
              className="page-btn"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft size={14} />
              Prev
            </button>
            <span className="pagination-page">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              className="page-btn"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              aria-label="Next page"
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </footer>
      </div>

      {selectedNeo && (
        <ObjectInspector
          object={selectedNeo}
          onClose={() => setSelectedNeo(null)}
          floating
        />
      )}
    </section>
  );
}
