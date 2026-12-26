import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { createEarthScene } from './earthScene.js';
import { sampleOrbitPathThree } from '../services/screeningMath.js';
import { CatalogSummary, ObjectInspector } from './ObjectInspector.jsx';
import { useOrbitClock } from '../services/clockContext.jsx';

export default function EarthViewport({
  catalog,
  catalogError,
  simulatedMission,
  demoThreat,
  selectedAlert,
  onClearAlert,
}) {
  const { timeMs } = useOrbitClock();
  const hostRef = useRef(null);
  const sceneRef = useRef(null);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [webglError, setWebglError] = useState(null);
  const [catalogSummary, setCatalogSummary] = useState(null);
  const [selectedObject, setSelectedObject] = useState(null);
  const [telemetry, setTelemetry] = useState({
    lat: '9.8',
    lon: '18.2',
    altKm: '19,160',
  });

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    try {
      const instance = createEarthScene(container, {
        onInteract: () => setHasInteracted(true),
        onTelemetry: (next) => setTelemetry(next),
        onSelectObject: (obj) => setSelectedObject(obj),
        onCatalogStats: (stats) => setCatalogSummary(stats),
      });
      sceneRef.current = instance;
      setWebglError(null);

      return () => {
        instance.dispose();
        sceneRef.current = null;
      };
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : 'WebGL context could not be initialized.',
      );
    }
  }, []);

  // Push loaded catalog into the scene
  useEffect(() => {
    if (catalog && sceneRef.current) {
      sceneRef.current.setCatalog(catalog);
    }
  }, [catalog]);

  // Keep live synthetic markers synced on Main Dashboard
  useEffect(() => {
    sceneRef.current?.setSyntheticObjects({ simulatedMission, demoThreat });
  }, [simulatedMission, demoThreat]);

  // Drive the 3D Earth, satellites, debris & synthetic craft directly from the shared UTC clock
  useEffect(() => {
    sceneRef.current?.setClockTimeMs(timeMs);
  }, [timeMs]);

  // Highlight selected screening alert pair & both orbital paths
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (!selectedAlert || !catalog) {
      scene.setHighlightPair(null);
      return;
    }

    const resolveDescriptor = (id, kind) => {
      if (kind === 'simulated' && simulatedMission) {
        return { kind: 'simulated', config: simulatedMission };
      }
      if (kind === 'demo' && demoThreat) {
        return { kind: 'demo', threat: demoThreat };
      }
      const match = catalog.objects.find((o) => o.id === id);
      return match ? { kind: 'real', satrec: match.satrec } : null;
    };

    const primDesc = resolveDescriptor(
      selectedAlert.primaryId,
      selectedAlert.primaryKind,
    );
    const secDesc = resolveDescriptor(
      selectedAlert.secondaryId,
      selectedAlert.secondaryKind,
    );

    if (!primDesc || !secDesc) {
      scene.setHighlightPair(null);
      return;
    }

    const primaryPath = sampleOrbitPathThree(primDesc, selectedAlert.tcaMs, 180);
    const secondaryPath = sampleOrbitPathThree(secDesc, selectedAlert.tcaMs, 180);

    scene.setHighlightPair({
      primaryPath,
      secondaryPath,
      primaryTcaEciKm: selectedAlert.primaryTcaEciKm,
      secondaryTcaEciKm: selectedAlert.secondaryTcaEciKm,
      severityColor: selectedAlert.severityColor,
    });
  }, [selectedAlert, catalog, simulatedMission, demoThreat]);

  const handleReset = () => {
    sceneRef.current?.resetView();
  };

  const handleCloseInspector = () => {
    sceneRef.current?.clearSelection();
  };

  const latDir = Number(telemetry.lat) >= 0 ? 'N' : 'S';
  const lonDir = Number(telemetry.lon) >= 0 ? 'E' : 'W';

  return (
    <section className="earth-stage" aria-label="Interactive 3D Earth view">
      <div ref={hostRef} className="earth-canvas-host" />

      <div className="viewport-overlay-top">
        <div className="viewport-heading">
          <h2 className="viewport-title">Main Dashboard</h2>
          <p className="viewport-subtitle">Earth orbital viewport</p>
        </div>

        <CatalogSummary summary={catalogSummary} error={catalogError} />
      </div>

      {selectedAlert && (
        <div className="highlight-banner" role="status">
          <span
            className="highlight-swatch"
            style={{ background: selectedAlert.severityColor }}
            aria-hidden="true"
          />
          <span className="highlight-text">
            {selectedAlert.primaryName} ↔ {selectedAlert.secondaryName}{' '}
            <strong>({selectedAlert.missDistanceKm.toFixed(2)} km)</strong>
          </span>
          {selectedAlert.isSimulated && (
            <span className="sim-badge is-compact">SIMULATED</span>
          )}
          <button
            type="button"
            className="highlight-clear-btn"
            onClick={onClearAlert}
            aria-label="Clear alert highlight"
          >
            <X size={13} strokeWidth={2} />
          </button>
        </div>
      )}

      <ObjectInspector
        object={selectedObject}
        onClose={handleCloseInspector}
      />

      <div className="viewport-overlay-bottom">
        <div className="viewport-actions">
          <button
            type="button"
            className="control-btn"
            onClick={handleReset}
            aria-label="Reset camera view"
          >
            <RotateCcw size={14} strokeWidth={1.9} />
            Reset view
          </button>
          <p
            className={`viewport-hint ${hasInteracted ? 'is-hidden' : ''}`}
            aria-hidden={hasInteracted}
          >
            Drag to rotate, scroll to zoom, click a point to inspect
          </p>
        </div>

        <div className="viewport-telemetry" aria-label="Camera position readout">
          {Math.abs(Number(telemetry.lat)).toFixed(1)}°{latDir}{' '}
          {Math.abs(Number(telemetry.lon)).toFixed(1)}°{lonDir} | alt{' '}
          {telemetry.altKm} km
        </div>
      </div>

      {webglError && (
        <div className="webgl-fallback" role="alert">
          <h2>3D viewport unavailable</h2>
          <p>{webglError}</p>
        </div>
      )}
    </section>
  );
}
