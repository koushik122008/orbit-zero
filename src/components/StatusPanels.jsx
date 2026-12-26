import React, { useEffect, useState } from 'react';
import { Rocket, ShieldAlert, FlaskConical, X } from 'lucide-react';
import {
  formatTimeToApproach,
  buildAlertExplanation,
} from '../services/screeningMath.js';
import { formatUpdatedTimestamp } from '../services/orbitCatalog.js';

function formatCountdown(netIso, nowMs) {
  if (!netIso) return 'TBD';
  const targetMs = Date.parse(netIso);
  if (!Number.isFinite(targetMs)) return 'TBD';
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Launched / Passed';

  const days = Math.floor(diffSec / 86400);
  const hrs = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  if (days > 0) {
    return `T- ${days}d ${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
  }
  return `T- ${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function getLaunchStatusTone(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'go' || s === 'success') return 'is-go';
  if (s === 'tbc') return 'is-tbc';
  if (s === 'hold' || s === 'failure') return 'is-hold';
  return 'is-tbd';
}

export default function StatusPanels({
  launchesFeed,
  launchesError,
  alerts = [],
  totalAlertsFound = 0,
  screeningState,
  selectedAlertId,
  onSelectAlert,
  demoThreat,
  onStageDemoThreat,
  onClearDemoThreat,
  canStageDemo,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [openPanel, setOpenPanel] = useState(null); // null | 'launches' | 'alerts'

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && openPanel) setOpenPanel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPanel]);

  const launches = launchesFeed?.items ?? [];
  const isScreening = screeningState?.status === 'running';
  const hasHigh = alerts.some((a) => a.severity === 'high');
  const hasMedium = alerts.some((a) => a.severity === 'medium');

  const togglePanel = (name) => {
    setOpenPanel((prev) => (prev === name ? null : name));
  };

  return (
    <div className="popout-hud" aria-label="Launches and alerts pop-out controls">
      {/* Compact Top-Right Trigger Pills */}
      <div className="popout-triggers">
        <button
          type="button"
          className={`popout-pill ${openPanel === 'launches' ? 'is-open' : ''}`}
          onClick={() => togglePanel('launches')}
          aria-expanded={openPanel === 'launches'}
          aria-controls="popout-launches"
        >
          <Rocket size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Launches</span>
          <span className="popout-count">{launches.length}</span>
        </button>

        <button
          type="button"
          className={`popout-pill is-alerts-pill ${
            openPanel === 'alerts' ? 'is-open' : ''
          } ${hasHigh ? 'is-high' : hasMedium ? 'is-medium' : ''}`}
          onClick={() => togglePanel('alerts')}
          aria-expanded={openPanel === 'alerts'}
          aria-controls="popout-alerts"
        >
          <span
            className={`alert-pill-dot ${
              hasHigh ? 'is-high' : hasMedium ? 'is-medium' : alerts.length > 0 ? 'is-low' : 'is-clear'
            }`}
            aria-hidden="true"
          />
          <ShieldAlert size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>Alerts</span>
          <span className="popout-count">{totalAlertsFound}</span>
        </button>
      </div>

      {/* Smooth Pop-Out: Launches */}
      <section
        id="popout-launches"
        className={`popout-card ${openPanel === 'launches' ? 'is-open' : ''}`}
        aria-labelledby="panel-launches-title"
        aria-hidden={openPanel !== 'launches'}
      >
        <header className="panel-header">
          <div className="panel-title-wrap">
            <span className="panel-icon" aria-hidden="true">
              <Rocket size={16} strokeWidth={1.8} />
            </span>
            <h2 id="panel-launches-title" className="panel-title">
              Launches
            </h2>
          </div>
          <div className="popout-header-right">
            <span className="panel-count">{launches.length}</span>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setOpenPanel(null)}
              aria-label="Close launches pop-out"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        <div className="panel-subbar">
          <span className="alerts-status-text">
            {launchesFeed?.fetchedAt
              ? `Updated ${formatUpdatedTimestamp(launchesFeed.fetchedAt)}`
              : 'Launch Library 2 cache'}
          </span>
          {(launchesError || launchesFeed?.lastError) && (
            <span className="panel-cached-tag" title={launchesError || launchesFeed?.lastError}>
              Cached
            </span>
          )}
        </div>

        <div className="launches-list popout-scroll" role="list" aria-label="Upcoming launches">
          {launches.length > 0 ? (
            launches.map((launch) => (
              <article key={launch.id} className="launch-item" role="listitem">
                <div className="launch-item-top">
                  <span className="launch-countdown">
                    {formatCountdown(launch.net, nowMs)}
                  </span>
                  <span
                    className={`launch-status-pill ${getLaunchStatusTone(launch.status)}`}
                    title={launch.statusName}
                  >
                    {launch.status}
                  </span>
                </div>
                <div className="launch-item-name">{launch.name}</div>
                <div className="launch-item-meta">
                  {launch.provider}
                  {launch.location ? ` · ${launch.location}` : ''}
                </div>
              </article>
            ))
          ) : (
            <div className="panel-empty is-compact">
              <span className="panel-empty-ring" aria-hidden="true">
                <Rocket size={15} strokeWidth={1.6} />
              </span>
              <p className="panel-empty-title">No launches cached</p>
              <p className="panel-empty-copy">
                {launchesError ||
                  launchesFeed?.lastError ||
                  'Run npm run refresh:feeds to cache upcoming Launch Library 2 missions.'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Smooth Pop-Out: Screening Alerts */}
      <section
        id="popout-alerts"
        className={`popout-card ${openPanel === 'alerts' ? 'is-open' : ''}`}
        aria-labelledby="panel-alerts-title"
        aria-hidden={openPanel !== 'alerts'}
      >
        <header className="panel-header">
          <div className="panel-title-wrap">
            <span className="panel-icon is-alert" aria-hidden="true">
              <ShieldAlert size={16} strokeWidth={1.8} />
            </span>
            <h2 id="panel-alerts-title" className="panel-title">
              Alerts
            </h2>
          </div>
          <div className="popout-header-right">
            <span className="panel-count">{totalAlertsFound}</span>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setOpenPanel(null)}
              aria-label="Close alerts pop-out"
            >
              <X size={14} />
            </button>
          </div>
        </header>

        <div className="alerts-toolbar">
          <span className="alerts-status-text">
            {isScreening
              ? `Screening 24h (${screeningState.progressPct ?? 0}%)…`
              : screeningState?.error
                ? 'Screening error'
                : screeningState?.durationMs != null
                  ? `24h: ${screeningState.durationMs} ms`
                  : 'Waiting for catalog…'}
          </span>

          {demoThreat ? (
            <button
              type="button"
              className="demo-threat-btn is-clear"
              onClick={onClearDemoThreat}
            >
              <X size={12} strokeWidth={2} />
              Clear demo
            </button>
          ) : (
            <button
              type="button"
              className="demo-threat-btn"
              onClick={onStageDemoThreat}
              disabled={!canStageDemo || isScreening}
              title="Creates a SIMULATED debris object on a close approach"
            >
              <FlaskConical size={12} strokeWidth={2} />
              Stage a demo threat
            </button>
          )}
        </div>

        {screeningState?.error && (
          <p className="alerts-error-copy" role="alert">
            {screeningState.error}
          </p>
        )}

        <div className="alerts-list popout-scroll" role="list" aria-label="Screening alerts">
          {alerts.length > 0 ? (
            alerts.map((alert) => {
              const isSelected = alert.id === selectedAlertId;
              const tcaLabel = formatTimeToApproach(alert.tcaMs, nowMs);
              const explanation = buildAlertExplanation({
                missDistanceKm: alert.missDistanceKm,
                tcaMs: alert.tcaMs,
                nowMs,
                isSimulated: alert.isSimulated,
                secondaryName: alert.secondaryName,
              });

              return (
                <button
                  key={alert.id}
                  type="button"
                  role="listitem"
                  className={`alert-card ${isSelected ? 'is-selected' : ''} is-${alert.severity}`}
                  onClick={() => {
                    onSelectAlert(isSelected ? null : alert);
                    if (!isSelected) setOpenPanel(null);
                  }}
                  aria-pressed={isSelected}
                >
                  <div className="alert-card-top">
                    <span className="alert-severity-tag">
                      <span
                        className="alert-severity-dot"
                        style={{ background: alert.severityColor }}
                        aria-hidden="true"
                      />
                      {alert.severityLabel}
                    </span>
                    <div className="alert-badges">
                      {alert.isSimulated && (
                        <span className="sim-badge is-compact">SIMULATED</span>
                      )}
                      <span className="alert-distance">
                        {alert.missDistanceKm.toFixed(2)} km
                      </span>
                    </div>
                  </div>

                  <div className="alert-names">
                    {alert.primaryName} ↔ {alert.secondaryName}
                  </div>

                  <div className="alert-tca">TCA {tcaLabel}</div>
                  <p className="alert-explanation">{explanation}</p>
                </button>
              );
            })
          ) : (
            <div className="panel-empty is-compact">
              <span className="panel-empty-ring is-alert" aria-hidden="true">
                <ShieldAlert size={15} strokeWidth={1.6} />
              </span>
              <p className="panel-empty-title">
                {isScreening ? 'Screening next 24 hours…' : 'No screening alerts'}
              </p>
              <p className="panel-empty-copy">
                No close approaches under 50 km were detected in the next 24
                hours. Use “Stage a demo threat” to preview a SIMULATED alert.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
