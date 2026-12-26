import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import * as satellite from 'satellite.js';
import { NAV_ITEMS } from './data/navigation.js';
import { loadOrbitCatalog } from './services/orbitCatalog.js';
import {
  evaluateSimulatedMissionEciKm,
  createDemoThreatForTarget,
} from './services/screeningMath.js';
import Sidebar, { OrbitZeroMark } from './components/Sidebar.jsx';
import EarthViewport from './components/EarthViewport.jsx';
import StatusPanels from './components/StatusPanels.jsx';
import LaunchSimulator from './components/LaunchSimulator.jsx';
import CatalogTablePage from './components/CatalogTablePage.jsx';
import AsteroidsPage from './components/AsteroidsPage.jsx';
import ComingSoon from './components/ComingSoon.jsx';

const OrbitalWhale = lazy(() => import('./components/OrbitalWhale.jsx'));

export default function App() {
  const [activeId, setActiveId] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState(null);

  const [asteroidsFeed, setAsteroidsFeed] = useState(null);
  const [asteroidsError, setAsteroidsError] = useState(null);
  const [launchesFeed, setLaunchesFeed] = useState(null);
  const [launchesError, setLaunchesError] = useState(null);

  // Shared Stage 3 simulated mission so Stage 4 screening can include it
  const [simulatedMission, setSimulatedMission] = useState(null);
  const [demoThreat, setDemoThreat] = useState(null);

  const [alerts, setAlerts] = useState([]);
  const [totalAlertsFound, setTotalAlertsFound] = useState(0);
  const [screeningState, setScreeningState] = useState({
    status: 'idle',
    progressPct: 0,
    durationMs: null,
    lastCheckedAt: null,
    error: null,
  });
  const [selectedAlert, setSelectedAlert] = useState(null);

  const workerRef = useRef(null);
  const savedWhaleStateRef = useRef(null);

  // Load cached CelesTrak GP JSON catalog once
  useEffect(() => {
    let cancelled = false;
    loadOrbitCatalog()
      .then((loaded) => {
        if (cancelled) return;
        setCatalog(loaded);
        setCatalogError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setCatalogError(
          err instanceof Error
            ? err.message
            : 'Could not load cached orbital catalog.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load cached Stage 5 feeds (NASA NeoWs & Launch Library 2)
  useEffect(() => {
    let cancelled = false;

    fetch('/data/asteroids-cache.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading asteroids cache`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setAsteroidsFeed(data);
        setAsteroidsError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setAsteroidsError(
          err instanceof Error ? err.message : 'Asteroids cache unavailable.',
        );
      });

    fetch('/data/launches-cache.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading launches cache`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setLaunchesFeed(data);
        setLaunchesError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLaunchesError(
          err instanceof Error ? err.message : 'Launches cache unavailable.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Run 24-hour coarse-to-fine screening inside a dedicated Web Worker
  useEffect(() => {
    if (!catalog?.rawGroups) return;

    workerRef.current?.terminate();
    const worker = new Worker(
      new URL('./workers/screeningWorker.js', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;

    setScreeningState((prev) => ({
      ...prev,
      status: 'running',
      progressPct: 0,
      durationMs: null,
      error: null,
    }));

    worker.onmessage = (event) => {
      const msg = event.data;
      if (msg?.type === 'progress') {
        const pct =
          msg.total > 0 ? Math.round((msg.done / msg.total) * 100) : 0;
        setScreeningState((prev) => ({
          ...prev,
          status: 'running',
          progressPct: pct,
        }));
      } else if (msg?.type === 'result') {
        setAlerts(msg.alerts ?? []);
        setTotalAlertsFound(msg.totalFound ?? (msg.alerts?.length ?? 0));
        setScreeningState({
          status: 'done',
          progressPct: 100,
          durationMs: msg.durationMs ?? 0,
          lastCheckedAt: new Date().toISOString(),
          error: null,
        });
        setSelectedAlert((prev) => {
          if (!prev) return null;
          return (
            (msg.alerts ?? []).find(
              (a) =>
                a.primaryId === prev.primaryId &&
                a.secondaryId === prev.secondaryId,
            ) ?? null
          );
        });
      }
    };

    worker.onerror = (err) => {
      setScreeningState((prev) => ({
        ...prev,
        status: 'error',
        progressPct: 0,
        durationMs: null,
        error: err?.message || 'Screening worker failed.',
      }));
    };

    worker.postMessage({
      startMs: Date.now(),
      rawGroups: catalog.rawGroups,
      simulatedMission,
      demoThreat,
    });

    return () => {
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, [catalog, simulatedMission, demoThreat]);

  const handleStageDemoThreat = useCallback(() => {
    if (!catalog) return;
    const tcaMs = Date.now() + 15 * 60 * 1000;

    if (simulatedMission) {
      const posKm = evaluateSimulatedMissionEciKm(simulatedMission, tcaMs);
      const posNext = evaluateSimulatedMissionEciKm(
        simulatedMission,
        tcaMs + 1000,
      );
      const velKm = {
        x: posNext.x - posKm.x,
        y: posNext.y - posKm.y,
        z: posNext.z - posKm.z,
      };
      setDemoThreat(
        createDemoThreatForTarget({
          targetName: simulatedMission.name,
          targetId: 'SIM-USER-CRAFT',
          posKm,
          velKm,
          tcaMs,
        }),
      );
      return;
    }

    const iss =
      catalog.objects.find((o) => o.id === '25544') ??
      catalog.objects.find((o) => o.type === 'satellite');
    if (!iss) return;

    const pv = satellite.propagate(iss.satrec, new Date(tcaMs));
    if (!pv?.position || typeof pv.position === 'boolean') return;

    setDemoThreat(
      createDemoThreatForTarget({
        targetName: iss.name,
        targetId: iss.id,
        posKm: pv.position,
        velKm:
          pv.velocity && typeof pv.velocity !== 'boolean' ? pv.velocity : null,
        tcaMs,
      }),
    );
  }, [catalog, simulatedMission]);

  const handleClearDemoThreat = useCallback(() => {
    setDemoThreat(null);
    setSelectedAlert((prev) => (prev?.secondaryIsSimulated ? null : prev));
  }, []);

  const handleViewAlertFromWhale = useCallback(
    (alert, snapshot) => {
      savedWhaleStateRef.current = snapshot ?? null;
      if (alert) {
        const matched = alerts.find(
          (a) =>
            a.id === alert.id ||
            (a.primaryId === alert.primaryId &&
              a.secondaryId === alert.secondaryId),
        );
        if (matched) {
          setSelectedAlert(matched);
        }
      }
      setActiveId('dashboard');
    },
    [alerts],
  );

  const handleClearSavedWhaleSnapshot = useCallback(() => {
    savedWhaleStateRef.current = null;
  }, []);

  const activeItem =
    NAV_ITEMS.find((item) => item.id === activeId) ?? NAV_ITEMS[0];

  return (
    <div className="app-shell">
      <header className="mobile-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <OrbitZeroMark className="brand-mark" />
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 600,
              fontSize: 16,
            }}
          >
            Orbit Zero
          </span>
        </div>
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={() => setSidebarOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={sidebarOpen}
        >
          <Menu size={18} />
        </button>
      </header>

      <Sidebar
        activeId={activeId}
        onSelect={setActiveId}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="workspace">
        {activeId === 'dashboard' ? (
          <div className="dashboard view-fade">
            <EarthViewport
              catalog={catalog}
              catalogError={catalogError}
              simulatedMission={simulatedMission}
              demoThreat={demoThreat}
              selectedAlert={selectedAlert}
              onClearAlert={() => setSelectedAlert(null)}
            />
            <StatusPanels
              launchesFeed={launchesFeed}
              launchesError={launchesError}
              alerts={alerts}
              totalAlertsFound={totalAlertsFound}
              screeningState={screeningState}
              selectedAlertId={selectedAlert?.id ?? null}
              onSelectAlert={setSelectedAlert}
              demoThreat={demoThreat}
              onStageDemoThreat={handleStageDemoThreat}
              onClearDemoThreat={handleClearDemoThreat}
              canStageDemo={Boolean(catalog)}
            />
          </div>
        ) : activeId === 'launch-satellite' ? (
          <LaunchSimulator
            initialConfig={simulatedMission}
            onMissionChange={setSimulatedMission}
          />
        ) : activeId === 'satellites' ? (
          <CatalogTablePage
            key="satellites"
            catalog={catalog}
            catalogError={catalogError}
            filterType="satellite"
          />
        ) : activeId === 'debris' ? (
          <CatalogTablePage
            key="debris"
            catalog={catalog}
            catalogError={catalogError}
            filterType="debris"
          />
        ) : activeId === 'asteroids' ? (
          <AsteroidsPage feed={asteroidsFeed} error={asteroidsError} />
        ) : activeId === 'orbital-whale' ? (
          <Suspense
            fallback={
              <div className="whale-loading">
                Loading Orbital Whale (fictional game)…
              </div>
            }
          >
            <OrbitalWhale
              alerts={alerts}
              screeningState={screeningState}
              savedSnapshot={savedWhaleStateRef.current}
              onClearSavedSnapshot={handleClearSavedWhaleSnapshot}
              onViewOnDashboard={handleViewAlertFromWhale}
            />
          </Suspense>
        ) : (
          <ComingSoon
            item={activeItem}
            onBack={() => setActiveId('dashboard')}
          />
        )}
      </main>
    </div>
  );
}
