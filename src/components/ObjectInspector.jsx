import React, { useEffect, useRef, useState } from 'react';
import { X, Satellite, Orbit, Sparkles, GripHorizontal } from 'lucide-react';
import { formatUpdatedTimestamp } from '../services/orbitCatalog.js';
import ObjectPreview3D from './ObjectPreview3D.jsx';

export function CatalogSummary({ summary, error }) {
  if (error) {
    return (
      <div className="catalog-summary is-error" role="alert">
        <span>GP data unavailable</span>
        <span className="catalog-summary-detail">{error}</span>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="catalog-summary" aria-live="polite">
        <span className="catalog-summary-detail">Loading CelesTrak GP cache…</span>
      </div>
    );
  }

  return (
    <div className="catalog-summary" aria-label="Tracked orbital catalog summary">
      <div className="catalog-counts">
        <span className="catalog-stat">
          <span className="legend-dot is-satellite" aria-hidden="true" />
          <strong>{summary.satellites.toLocaleString('en-US')}</strong>
          <span className="catalog-stat-label">satellites</span>
        </span>
        <span className="catalog-divider" aria-hidden="true" />
        <span className="catalog-stat">
          <span className="legend-dot is-debris" aria-hidden="true" />
          <strong>{summary.debris.toLocaleString('en-US')}</strong>
          <span className="catalog-stat-label">debris</span>
        </span>
      </div>
      <div className="catalog-updated">
        Updated {formatUpdatedTimestamp(summary.fetchedAt)}
      </div>
    </div>
  );
}

function getInitialBlockPositions() {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const gap = 12;
  const isCompact = vw <= 760;
  const descW = isCompact ? Math.max(160, Math.floor((vw - 36) * 0.48)) : 284;
  const viewW = isCompact ? Math.max(160, Math.floor((vw - 36) * 0.52)) : 332;
  const totalW = descW + gap + viewW;
  const startX = Math.max(12, Math.round((vw - totalW) / 2));
  const startY = Math.max(68, Math.round((vh - 310) / 2));

  return {
    details: { x: startX, y: startY, w: descW },
    preview: { x: startX + descW + gap, y: startY, w: viewW },
  };
}

function clampToViewport(x, y, w, h = 120) {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const maxX = Math.max(8, vw - Math.min(w, vw - 16) - 8);
  const maxY = Math.max(60, vh - Math.min(h, 140));
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(8, y), maxY),
  };
}

export function ObjectInspector({ object, onClose }) {
  const [positions, setPositions] = useState(getInitialBlockPositions);
  const dragRef = useRef(null);

  // Re-center side-by-side layout only if a viewport resize pushes blocks offscreen
  useEffect(() => {
    const handleResize = () => {
      setPositions((prev) => ({
        details: {
          ...prev.details,
          ...clampToViewport(prev.details.x, prev.details.y, prev.details.w),
        },
        preview: {
          ...prev.preview,
          ...clampToViewport(prev.preview.x, prev.preview.y, prev.preview.w),
        },
      }));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (!object) return null;

  const modelType =
    object.type === 'asteroid'
      ? 'asteroid'
      : object.type === 'debris'
        ? 'debris'
        : 'satellite';

  const isSatellite = modelType === 'satellite';
  const isAsteroid = modelType === 'asteroid';

  const stopBubble = (e) => {
    e.stopPropagation();
  };

  const startDrag = (blockKey) => (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();

    const start = positions[blockKey];
    dragRef.current = {
      blockKey,
      pointerId: e.pointerId,
      originX: e.clientX,
      originY: e.clientY,
      startX: start.x,
      startY: start.y,
      w: start.w,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (blockKey) => (e) => {
    const d = dragRef.current;
    if (!d || d.blockKey !== blockKey || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const next = clampToViewport(
      d.startX + (e.clientX - d.originX),
      d.startY + (e.clientY - d.originY),
      d.w,
    );
    setPositions((prev) => ({
      ...prev,
      [blockKey]: { ...prev[blockKey], x: next.x, y: next.y },
    }));
  };

  const endDrag = (e) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      e.stopPropagation();
    }
  };

  return (
    <div className="inspector-layer" aria-live="polite">
      {/* Draggable Block 1: Description */}
      <section
        className="inspector-block is-details is-draggable"
        role="dialog"
        aria-modal="false"
        aria-label={`${object.name} description`}
        style={{
          left: `${positions.details.x}px`,
          top: `${positions.details.y}px`,
          width: `${positions.details.w}px`,
        }}
        onPointerDown={stopBubble}
        onPointerUp={stopBubble}
        onWheel={stopBubble}
      >
        <div
          className="inspector-drag-bar"
          onPointerDown={startDrag('details')}
          onPointerMove={onDragMove('details')}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          title="Drag to move description block"
        >
          <span className="drag-handle-group">
            <GripHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
            <span
              className={`inspector-badge ${
                isSatellite
                  ? 'is-satellite'
                  : isAsteroid
                    ? 'is-asteroid'
                    : 'is-debris'
              }`}
            >
              {isSatellite ? (
                <Satellite size={12} strokeWidth={2} aria-hidden="true" />
              ) : isAsteroid ? (
                <Sparkles size={12} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Orbit size={12} strokeWidth={2} aria-hidden="true" />
              )}
              {object.typeLabel}
            </span>
          </span>
          <button
            type="button"
            className="inspector-close"
            onClick={onClose}
            aria-label="Close object details"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        <h3 className="inspector-name">{object.name}</h3>

        {isAsteroid ? (
          <dl className="inspector-grid">
            <div className="inspector-field is-wide">
              <dt>Close-approach date</dt>
              <dd className="is-mono">{object.approachDate || '—'}</dd>
            </div>
            <div className="inspector-field">
              <dt>Miss distance</dt>
              <dd className="is-mono">{object.missDistanceText || '—'}</dd>
            </div>
            <div className="inspector-field">
              <dt>Estimated size</dt>
              <dd className="is-mono">{object.sizeText || '—'}</dd>
            </div>
            <div className="inspector-field">
              <dt>Relative speed</dt>
              <dd className="is-mono">{object.speedText || '—'}</dd>
            </div>
            <div className="inspector-field">
              <dt>Hazard flag</dt>
              <dd>
                <span
                  className={`hazard-pill ${
                    object.isHazardous ? 'is-hazardous' : 'is-standard'
                  }`}
                >
                  {object.isHazardous ? 'Hazardous' : 'Standard'}
                </span>
              </dd>
            </div>
          </dl>
        ) : (
          <dl className="inspector-grid">
            <div className="inspector-field">
              <dt>Catalog ID</dt>
              <dd className="is-mono">{object.noradId}</dd>
            </div>
            <div className="inspector-field">
              <dt>Altitude</dt>
              <dd className="is-mono">
                {object.altitudeKm != null && Number.isFinite(object.altitudeKm)
                  ? `${object.altitudeKm.toLocaleString('en-US', {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })} km`
                  : 'Unavailable'}
              </dd>
            </div>
            {object.incDeg != null && Number.isFinite(object.incDeg) && (
              <div className="inspector-field">
                <dt>Inclination</dt>
                <dd className="is-mono">{object.incDeg.toFixed(2)}°</dd>
              </div>
            )}
            {object.periodMin != null && Number.isFinite(object.periodMin) && (
              <div className="inspector-field">
                <dt>Period</dt>
                <dd className="is-mono">{object.periodMin.toFixed(1)} min</dd>
              </div>
            )}
            <div className="inspector-field is-wide">
              <dt>Type</dt>
              <dd>
                {object.typeLabel} ({object.groupLabel})
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Draggable Block 2: 3D View */}
      <section
        className="inspector-block is-preview is-draggable"
        role="dialog"
        aria-modal="false"
        aria-label={`${object.name} 3D view`}
        style={{
          left: `${positions.preview.x}px`,
          top: `${positions.preview.y}px`,
          width: `${positions.preview.w}px`,
        }}
        onPointerDown={stopBubble}
        onPointerUp={stopBubble}
        onWheel={stopBubble}
      >
        <div
          className="inspector-drag-bar"
          onPointerDown={startDrag('preview')}
          onPointerMove={onDragMove('preview')}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          title="Drag to move 3D view block"
        >
          <span className="drag-handle-group">
            <GripHorizontal size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="inspector-preview-label">3D View</span>
          </span>
          <button
            type="button"
            className="inspector-close"
            onClick={onClose}
            aria-label="Close 3D view"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        <ObjectPreview3D
          type={modelType}
          seedKey={object.noradId ?? object.id ?? object.name}
        />
      </section>
    </div>
  );
}
