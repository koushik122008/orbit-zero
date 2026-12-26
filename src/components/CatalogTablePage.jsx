import React, { useMemo, useState } from 'react';
import * as satellite from 'satellite.js';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Satellite,
  Orbit,
} from 'lucide-react';
import { formatUpdatedTimestamp } from '../services/orbitCatalog.js';
import { ObjectInspector } from './ObjectInspector.jsx';

const PAGE_SIZE = 25;
const RAD2DEG = 180 / Math.PI;

const DEBRIS_GROUP_FILTERS = [
  { key: 'all', label: 'All debris' },
  { key: 'fengyun-1c-debris', label: 'Fengyun-1C' },
  { key: 'cosmos-2251-debris', label: 'Cosmos 2251' },
  { key: 'iridium-33-debris', label: 'Iridium 33' },
];

function SortIcon({ active, direction }) {
  if (!active) return <ArrowUpDown size={12} strokeWidth={1.8} className="sort-icon" />;
  return direction === 'asc' ? (
    <ArrowUp size={12} strokeWidth={2.2} className="sort-icon is-active" />
  ) : (
    <ArrowDown size={12} strokeWidth={2.2} className="sort-icon is-active" />
  );
}

export default function CatalogTablePage({ catalog, catalogError, filterType }) {
  const isSatellite = filterType === 'satellite';
  const title = isSatellite ? 'Satellites' : 'Debris';
  const subtitle = isSatellite
    ? 'Tracked stations from CelesTrak GP JSON (stations)'
    : 'Tracked fragments from CelesTrak GP JSON debris catalogs';

  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [sortKey, setSortKey] = useState('name');
  const [sortDir, setSortDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [selectedRow, setSelectedRow] = useState(null);

  // Derive orbital table rows once per catalog load using satellite.js
  const rows = useMemo(() => {
    if (!catalog?.objects) return [];
    const now = new Date();
    const gmst = satellite.gstime(now);

    return catalog.objects
      .filter((o) => o.type === filterType)
      .map((obj) => {
        const sr = obj.satrec;
        const incDeg = Number.isFinite(sr?.inclo) ? sr.inclo * RAD2DEG : null;
        const periodMin =
          Number.isFinite(sr?.no) && sr.no > 0 ? (2 * Math.PI) / sr.no : null;

        let altitudeKm = null;
        try {
          const pv = satellite.propagate(sr, now);
          if (pv?.position && typeof pv.position !== 'boolean') {
            const geo = satellite.eciToGeodetic(pv.position, gmst);
            if (Number.isFinite(geo.height)) {
              altitudeKm = geo.height;
            }
          }
        } catch {
          altitudeKm = null;
        }

        return {
          id: obj.id,
          name: obj.name,
          noradId: Number(obj.noradId),
          noradLabel: String(obj.noradId),
          group: obj.group,
          groupLabel: obj.groupLabel,
          altitudeKm,
          incDeg,
          periodMin,
        };
      });
  }, [catalog, filterType]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (!isSatellite && groupFilter !== 'all' && row.group !== groupFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.noradLabel.includes(q) ||
        row.groupLabel.toLowerCase().includes(q)
      );
    });
  }, [rows, query, groupFilter, isSatellite]);

  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    const dir = sortDir === 'asc' ? 1 : -1;

    list.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'string') return av.localeCompare(bv) * dir;
      return (av - bv) * dir;
    });

    return list;
  }, [filteredRows, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pageRows = sortedRows.slice(startIdx, startIdx + PAGE_SIZE);

  const toggleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const handleSearchChange = (e) => {
    setQuery(e.target.value);
    setPage(1);
  };

  const handleGroupChange = (key) => {
    setGroupFilter(key);
    setPage(1);
  };

  const columns = [
    { key: 'name', label: 'Name', align: 'left' },
    { key: 'noradId', label: 'Catalog ID', align: 'right' },
    { key: 'groupLabel', label: 'Group', align: 'left' },
    { key: 'altitudeKm', label: 'Altitude (km)', align: 'right' },
    { key: 'incDeg', label: 'Inclination (°)', align: 'right' },
    { key: 'periodMin', label: 'Period (min)', align: 'right' },
  ];

  return (
    <section className="table-page view-fade" aria-labelledby="catalog-page-title">
      <header className="table-page-header">
        <div className="table-page-title-wrap">
          <span
            className={`page-emblem ${isSatellite ? 'is-satellite' : 'is-debris'}`}
            aria-hidden="true"
          >
            {isSatellite ? <Satellite size={18} /> : <Orbit size={18} />}
          </span>
          <div>
            <h2 id="catalog-page-title" className="table-page-title">
              {title}
            </h2>
            <p className="table-page-subtitle">{subtitle}</p>
          </div>
        </div>

        <div className="table-meta-pill">
          <strong>{rows.length.toLocaleString('en-US')}</strong> cached
          <span className="meta-sep">|</span>
          <span>
            Updated {formatUpdatedTimestamp(catalog?.fetchedAt)}
          </span>
        </div>
      </header>

      {catalogError && (
        <div className="feed-banner is-error" role="alert">
          {catalogError}
        </div>
      )}

      <div className="table-toolbar">
        <label className="search-box">
          <Search size={14} strokeWidth={1.9} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={handleSearchChange}
            placeholder={`Search ${title.toLowerCase()} by name, catalog ID, or group…`}
            aria-label={`Search ${title}`}
          />
        </label>

        {!isSatellite && (
          <div className="filter-chips" role="group" aria-label="Debris group filter">
            {DEBRIS_GROUP_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`filter-chip ${groupFilter === f.key ? 'is-active' : ''}`}
                onClick={() => handleGroupChange(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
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
              {!catalog ? (
                <tr>
                  <td colSpan={6} className="table-empty-cell">
                    Loading CelesTrak GP JSON catalog…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="table-empty-cell">
                    No matching objects found.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isRowSelected =
                    selectedRow &&
                    selectedRow.id === row.id &&
                    selectedRow.group === row.group;
                  const openRow = () =>
                    setSelectedRow({
                      id: row.id,
                      noradId: row.noradLabel,
                      name: row.name,
                      type: filterType,
                      typeLabel: isSatellite ? 'Satellite' : 'Debris',
                      group: row.group,
                      groupLabel: row.groupLabel,
                      altitudeKm: row.altitudeKm,
                      incDeg: row.incDeg,
                      periodMin: row.periodMin,
                    });
                  return (
                    <tr
                      key={`${row.group}-${row.id}`}
                      className={`is-clickable ${isRowSelected ? 'is-row-selected' : ''}`}
                      tabIndex={0}
                      onClick={openRow}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openRow();
                        }
                      }}
                    >
                      <td className="cell-name">{row.name}</td>
                      <td className="is-right is-mono">{row.noradLabel}</td>
                      <td>
                        <span
                          className={`table-group-pill ${
                            isSatellite ? 'is-satellite' : 'is-debris'
                          }`}
                        >
                          {row.groupLabel}
                        </span>
                      </td>
                      <td className="is-right is-mono">
                        {row.altitudeKm != null
                          ? row.altitudeKm.toLocaleString('en-US', {
                              minimumFractionDigits: 1,
                              maximumFractionDigits: 1,
                            })
                          : 'Decayed'}
                      </td>
                      <td className="is-right is-mono">
                        {row.incDeg != null ? `${row.incDeg.toFixed(2)}°` : '—'}
                      </td>
                      <td className="is-right is-mono">
                        {row.periodMin != null ? row.periodMin.toFixed(1) : '—'}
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
            {sortedRows.length === 0
              ? '0 results'
              : `Showing ${(startIdx + 1).toLocaleString('en-US')}–${Math.min(
                  startIdx + PAGE_SIZE,
                  sortedRows.length,
                ).toLocaleString('en-US')} of ${sortedRows.length.toLocaleString('en-US')}`}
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

      {selectedRow && (
        <ObjectInspector
          object={selectedRow}
          onClose={() => setSelectedRow(null)}
          floating
        />
      )}
    </section>
  );
}
