import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Menu, X, ChevronRight, MessageSquare } from 'lucide-react';
import * as satellite from 'satellite.js';
import { NAV_ITEMS } from './data/navigation.js';
import { loadOrbitCatalog, loadSnapshotIndex } from './services/orbitCatalog.js';
import {
  evaluateSimulatedMissionEciKm,
  createDemoThreatForTarget,
  DEFAULT_THRESHOLDS,
} from './services/screeningMath.js';
import { saveScreeningRun } from './services/alertHistoryStore.js';
import {
  exportReportJson,
  exportAlertsCsv,
  exportReportPdfPrint,
} from './services/reportExporter.js';
import { useOrbitClock } from './services/clockContext.jsx';
import Sidebar, { OrbitZeroMark } from './components/Sidebar.jsx';
import EarthViewport from './components/EarthViewport.jsx';
import StatusPanels from './components/StatusPanels.jsx';
import LaunchSimulator from './components/LaunchSimulator.jsx';
import CatalogTablePage from './components/CatalogTablePage.jsx';
import AsteroidsPage from './components/AsteroidsPage.jsx';
import EncounterWorkspace from './components/EncounterWorkspace.jsx';
import WhatIfLab from './components/WhatIfLab.jsx';
import AnalyticsPage from './components/AnalyticsPage.jsx';
import AssistantPanel from './components/AssistantPanel.jsx';
import LabsPage from './components/LabsPage.jsx';
import ClockBar from './components/ClockBar.jsx';
import ComingSoon from './components/ComingSoon.jsx';

const OrbitalWhale = lazy(() => import('./components/OrbitalWhale.jsx'));

const TOUR_STEPS = [
  {
    title: '1. Real Orbital Catalog',
    text: 'Orbit Zero displays CelesTrak GP JSON orbits, launches, and NOAA space weather using a shared UTC clock.',
    route: 'dashboard',
  },
  {
    title: '2. Sriharikota Simulated Launch',
    text: 'Design or launch a simulated satellite from Sriharikota (500 km, 45°, SIMULATED).',
    route: 'launch-satellite',
  },
  {
    title: '3. Encounter Replay',
    text: 'Inspect separation, relative speed, TCA, and the magnified local view with a km scale bar.',
    route: 'encounter',
  },
  {
    title: '4. What-if Comparison',
    text: 'Modify Scenario B against the exact same frozen threat and compare separation, new passes, and Δv.',
    route: 'what-if',
  },
  {
    title: '5. Ask & Export Report',
    text: 'Query Orbit Zero offline with cited evidence or export verified PDF, CSV, and JSON reports.',
    route: 'assistant',
  },
];

export default function App() {
  const { setTcaTargetMs, jumpTo, setSourceMode } = useOrbitClock();

  const [activeId, setActiveId] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [catalog, setCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState(null);
  const [snapshotIndex, setSnapshotIndex] = useState({ retentionLimit: 30, snapshots: [] });
  const [activeSnapshotFile, setActiveSnapshotFile] = useState(null);

  const [asteroidsFeed, setAsteroidsFeed] = useState(null);
  const [asteroidsError, setAsteroidsError] = useState(null);
  const [launchesFeed, setLaunchesFeed] = useState(null);
  const [launchesError, setLaunchesError] = useState(null);
  const [spaceWeather, setSpaceWeather] = useState(null);

  // Shared Stage 3 simulated mission so Stage 4 screening & What-if Lab can include it
  const [simulatedMission, setSimulatedMission] = useState(null);
  const [demoThreat, setDemoThreat] = useState(null);

  const [alerts, setAlerts] = useState([]);
  const [totalAlertsFound, setTotalAlertsFound] = useState(0);
  const [screeningState, setScreeningState] = useState({
    runId: null,
    status: 'idle',
    progressPct: 0,
    durationMs: null,
    coveragePct: null,
    excludedCount: 0,
    monitoredCount: 0,
    debrisCount: 0,
    thresholds: DEFAULT_THRESHOLDS,
    lastCheckedAt: null,
    error: null,
  });
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [showEncounterWorkspace, setShowEncounterWorkspace] = useState(false);
  const [latestWhatIf, setLatestWhatIf] = useState(null);

  // Persistent Watchlist by NORAD ID
  const [watchlist, setWatchlist] = useState(() => {
    try {
      const raw = localStorage.getItem('orbit-zero-watchlist');
      const parsed = raw ? JSON.parse(raw) : ['25544'];
      return Array.isArray(parsed) ? parsed : ['25544'];
    } catch {
      return ['25544'];
    }
  });

  // Guided 90s tour, floating chat pop-out & offline demo status
  const [tourStep, setTourStep] = useState(null);
  const [offlineStatus, setOfflineStatus] = useState(null);
  const [chatPopoutOpen, setChatPopoutOpen] = useState(false);

  const workerRef = useRef(null);
  const activeRunIdRef = useRef(null);
  const savedWhaleStateRef = useRef(null);

  const toggleWatchlist = useCallback((id) => {
    const key = String(id);
    setWatchlist((prev) => {
      const next = prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key];
      try {
        localStorage.setItem('orbit-zero-watchlist', JSON.stringify(next));
      } catch {
        // ignore quota
      }
      return next;
    });
  }, []);

  // Load cached CelesTrak GP JSON catalog & snapshot index once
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

    loadSnapshotIndex().then((idx) => {
      if (!cancelled) setSnapshotIndex(idx);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load cached Stage 5 + Space Weather feeds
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

    fetch('/data/space-weather-cache.json', { cache: 'no-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!cancelled) setSpaceWeather(data);
      })
      .catch(() => {
        if (!cancelled) setSpaceWeather(null);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Run 24-hour coarse-to-fine + sub-second screening inside a dedicated Web Worker
  useEffect(() => {
    if (!catalog?.rawGroups) return;

    workerRef.current?.terminate();
    const worker = new Worker(
      new URL('./workers/screeningWorker.js', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;

    const runId = `run-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    activeRunIdRef.current = runId;

    setScreeningState((prev) => ({
      ...prev,
      runId,
      status: 'running',
      progressPct: 0,
      durationMs: null,
      error: null,
    }));

    worker.onmessage = (event) => {
      const msg = event.data;
      // Reject stale worker results cleanly
      if (!msg || msg.runId !== activeRunIdRef.current) return;

      if (msg.type === 'progress') {
        const pct =
          msg.total > 0 ? Math.round((msg.done / msg.total) * 100) : 0;
        setScreeningState((prev) => ({
          ...prev,
          status: 'running',
          progressPct: pct,
        }));
      } else if (msg.type === 'result') {
        if (msg.status === 'error') {
          setScreeningState((prev) => ({
            ...prev,
            status: 'error',
            progressPct: 0,
            durationMs: msg.durationMs ?? 0,
            error: msg.error || 'Screening worker failed.',
          }));
          return;
        }

        const nextAlerts = msg.alerts ?? [];
        setAlerts(nextAlerts);
        setTotalAlertsFound(msg.totalFound ?? nextAlerts.length);
        setScreeningState({
          runId: msg.runId,
          status: 'done',
          progressPct: 100,
          durationMs: msg.durationMs ?? 0,
          coveragePct: msg.coveragePct ?? null,
          excludedCount: msg.excludedCount ?? 0,
          monitoredCount: msg.monitoredCount ?? 0,
          debrisCount: msg.debrisCount ?? 0,
          thresholds: msg.thresholds ?? DEFAULT_THRESHOLDS,
          lastCheckedAt: new Date().toISOString(),
          error: null,
        });

        // Persist all non-simulated alerts in IndexedDB (no 40-item truncation)
        saveScreeningRun(
          {
            runId: msg.runId,
            screenedAt: msg.screenedAt,
            totalFound: msg.totalFound ?? nextAlerts.length,
            durationMs: msg.durationMs ?? 0,
            coveragePct: msg.coveragePct ?? null,
          },
          nextAlerts,
        ).catch(() => {});

        setSelectedAlert((prev) => {
          if (!prev) return null;
          return (
            nextAlerts.find(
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
      runId,
      startMs: Date.now(),
      rawGroups: catalog.rawGroups,
      simulatedMission,
      demoThreat,
      thresholds: DEFAULT_THRESHOLDS,
      catalogFetchedAt: catalog.fetchedAt,
    });

    return () => {
      worker.terminate();
      if (workerRef.current === worker) {
        workerRef.current = null;
      }
    };
  }, [catalog, simulatedMission, demoThreat]);

  // Keep shared clock's TCA shortcut synced with selected alert
  useEffect(() => {
    setTcaTargetMs(selectedAlert?.tcaMs ?? null);
  }, [selectedAlert, setTcaTargetMs]);

  const handleSelectSnapshot = useCallback(async (snap) => {
    if (!snap?.file) return;
    try {
      const loaded = await loadOrbitCatalog(snap.file, {
        isSnapshot: true,
        snapshotId: snap.id,
      });
      setCatalog(loaded);
      setActiveSnapshotFile(snap.file);
      setSourceMode('replay');
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Could not load snapshot.');
    }
  }, [setSourceMode]);

  const handleSelectAlert = useCallback((alert) => {
    setSelectedAlert(alert);
    if (alert) {
      setShowEncounterWorkspace(true);
    } else {
      setShowEncounterWorkspace(false);
    }
  }, []);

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
    setShowEncounterWorkspace(false);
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

  const handlePrepareOfflineDemo = useCallback(async () => {
    try {
      setOfflineStatus('Caching app shell, textures, and demo snapshots…');
      if ('caches' in window) {
        const cache = await caches.open('orbit-zero-v2.0.0');
        await cache.addAll([
          '/',
          '/index.html',
          '/data/gp-cache.json',
          '/data/asteroids-cache.json',
          '/data/launches-cache.json',
          '/data/space-weather-cache.json',
          '/data/snapshots/index.json',
          '/textures/earth-blue-marble.jpg',
        ]);
      }
      if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
        await navigator.serviceWorker.register('/sw.js').catch(() => {});
      }
      setOfflineStatus(`Offline demo prepared at ${new Date().toLocaleTimeString()}.`);
    } catch (err) {
      setOfflineStatus(`Offline prep warning: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const handleResetOfflineDemo = useCallback(async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('orbit-zero')).map((k) => caches.delete(k)));
      }
      setOfflineStatus('Offline demo caches cleared.');
    } catch {
      setOfflineStatus('Could not clear caches.');
    }
  }, []);

  const handleAssistantNavigate = useCallback(
    (link) => {
      if (!link) return;
      if (link.target === 'encounter') {
        const found = alerts.find((a) => a.id === link.alertId) ?? alerts[0];
        if (found) {
          setSelectedAlert(found);
          setShowEncounterWorkspace(true);
          jumpTo(found.tcaMs, found.isSimulated ? 'simulated' : 'replay', true);
        }
        setActiveId('dashboard');
        return;
      }
      setActiveId(link.target);
    },
    [alerts, jumpTo],
  );

  const exportCtx = {
    alerts,
    screeningState,
    catalog,
    whatIf: latestWhatIf,
    selectedAlert,
  };

  const activeItem =
    NAV_ITEMS.find((item) => item.id === activeId) ?? NAV_ITEMS[0];
  const hideClockBar = activeId === 'orbital-whale' || activeId === 'launch-satellite';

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
        onSelect={(id) => {
          setActiveId(id);
          if (id !== 'dashboard') setShowEncounterWorkspace(false);
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <main className={`workspace ${hideClockBar ? '' : 'has-clock-bar'}`}>
        {tourStep !== null && TOUR_STEPS[tourStep] && (
          <div className="guided-tour-banner" role="region" aria-label="Guided 90-second presentation">
            <div>
              <strong>{TOUR_STEPS[tourStep].title}</strong> — {TOUR_STEPS[tourStep].text}
            </div>
            <div className="tour-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  const next = tourStep + 1;
                  if (next >= TOUR_STEPS.length) {
                    setTourStep(null);
                    return;
                  }
                  const target = TOUR_STEPS[next].route;
                  if (target === 'encounter') {
                    if (alerts.length > 0) {
                      setSelectedAlert(alerts[0]);
                      setShowEncounterWorkspace(true);
                    } else {
                      handleStageDemoThreat();
                    }
                    setActiveId('dashboard');
                  } else {
                    setActiveId(target);
                  }
                  setTourStep(next);
                }}
              >
                {tourStep + 1 >= TOUR_STEPS.length ? 'Finish tour' : 'Next'} <ChevronRight size={13} />
              </button>
              <button
                type="button"
                className="icon-close-btn"
                onClick={() => setTourStep(null)}
                aria-label="Skip guided tour"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="workspace-content">
          {activeId === 'dashboard' ? (
            showEncounterWorkspace && selectedAlert ? (
              <EncounterWorkspace
                alert={selectedAlert}
                catalog={catalog}
                simulatedMission={simulatedMission}
                demoThreat={demoThreat}
                thresholds={screeningState.thresholds}
                onClose={() => setShowEncounterWorkspace(false)}
                onOpenWhatIf={() => {
                  setShowEncounterWorkspace(false);
                  setActiveId('what-if');
                }}
                onExportReport={() => exportReportPdfPrint(exportCtx)}
              />
            ) : (
              <div className="dashboard is-full-globe view-fade">
                <EarthViewport
                  catalog={catalog}
                  catalogError={catalogError}
                  simulatedMission={simulatedMission}
                  demoThreat={demoThreat}
                  selectedAlert={selectedAlert}
                  onClearAlert={() => {
                    setSelectedAlert(null);
                    setShowEncounterWorkspace(false);
                  }}
                />
                <StatusPanels
                  launchesFeed={launchesFeed}
                  launchesError={launchesError}
                  alerts={alerts}
                  totalAlertsFound={totalAlertsFound}
                  screeningState={screeningState}
                  selectedAlertId={selectedAlert?.id ?? null}
                  onSelectAlert={handleSelectAlert}
                  demoThreat={demoThreat}
                  onStageDemoThreat={handleStageDemoThreat}
                  onClearDemoThreat={handleClearDemoThreat}
                  canStageDemo={Boolean(catalog)}
                />
              </div>
            )
          ) : activeId === 'launch-satellite' ? (
            <LaunchSimulator
              initialConfig={simulatedMission}
              onMissionChange={setSimulatedMission}
            />
          ) : activeId === 'what-if' ? (
            <WhatIfLab
              catalog={catalog}
              initialAlert={selectedAlert}
              onSelectScenarioBForExport={setLatestWhatIf}
              onExportComparison={() => exportReportJson(exportCtx)}
            />
          ) : activeId === 'analytics' ? (
            <AnalyticsPage
              catalog={catalog}
              spaceWeather={spaceWeather}
              snapshotIndex={snapshotIndex}
              onSelectSnapshot={handleSelectSnapshot}
              activeSnapshotFile={activeSnapshotFile}
              watchlist={watchlist}
              onToggleWatchlist={toggleWatchlist}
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
          ) : activeId === 'assistant' ? (
            <AssistantPanel
              catalog={catalog}
              alerts={alerts}
              selectedAlert={selectedAlert}
              screeningState={screeningState}
              whatIf={latestWhatIf}
              onNavigate={handleAssistantNavigate}
            />
          ) : activeId === 'labs' ? (
            <LabsPage
              snapshotIndex={snapshotIndex}
              onPrepareOfflineDemo={handlePrepareOfflineDemo}
              onResetOfflineDemo={handleResetOfflineDemo}
              offlineStatus={offlineStatus}
              onStartTour={() => {
                setActiveId('dashboard');
                setTourStep(0);
              }}
              onExportJson={() => exportReportJson(exportCtx)}
              onExportCsv={() => exportAlertsCsv(alerts)}
              onExportPdf={() => exportReportPdfPrint(exportCtx)}
            />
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
        </div>

        {!hideClockBar && (
          <ClockBar
            onJumpToTca={
              selectedAlert
                ? () => {
                    jumpTo(
                      selectedAlert.tcaMs,
                      selectedAlert.isSimulated ? 'simulated' : 'replay',
                      true,
                    );
                    setActiveId('dashboard');
                    setShowEncounterWorkspace(true);
                  }
                : null
            }
            activeTcaLabel={
              selectedAlert
                ? `Jump to TCA: ${selectedAlert.primaryName} ↔ ${selectedAlert.secondaryName}`
                : null
            }
          />
        )}

        {/* Smooth floating Ask Orbit Zero chatbot bubble (available everywhere except game & chat page) */}
        {!hideClockBar && activeId !== 'assistant' && (
          <>
            <div
              className={`chat-drawer ${chatPopoutOpen ? 'is-open' : ''}`}
              aria-hidden={!chatPopoutOpen}
            >
              <AssistantPanel
                compact
                catalog={catalog}
                alerts={alerts}
                selectedAlert={selectedAlert}
                screeningState={screeningState}
                whatIf={latestWhatIf}
                onNavigate={handleAssistantNavigate}
                onClose={() => setChatPopoutOpen(false)}
              />
            </div>

            <button
              type="button"
              className={`chat-fab ${chatPopoutOpen ? 'is-open' : ''}`}
              onClick={() => setChatPopoutOpen((v) => !v)}
              aria-expanded={chatPopoutOpen}
              aria-label={chatPopoutOpen ? 'Close Ask Orbit Zero chat' : 'Open Ask Orbit Zero chat'}
              title="Ask Orbit Zero"
            >
              {chatPopoutOpen ? <X size={18} /> : <MessageSquare size={18} />}
              {!chatPopoutOpen && <span>Ask</span>}
            </button>
          </>
        )}
      </main>
    </div>
  );
}
