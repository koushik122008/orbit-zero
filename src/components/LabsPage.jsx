import React, { useEffect, useState } from 'react';
import {
  FlaskConical,
  HardDrive,
  Bell,
  Cpu,
  Magnet,
  Wrench,
  Eye,
  Trash2,
  Download,
  RefreshCw,
} from 'lucide-react';
import { detectSnapshotAnomalies } from '../services/assistantTools.js';

const REMOVAL_CONCEPTS = [
  {
    id: 'arm',
    name: 'Robotic Capture Arm',
    material: 'Large intact upper stages / rigid bodies',
    deltaVNote: 'Requires close rendezvous matching spin rate.',
    limitation: 'Conceptual only — physical contact dynamics not modeled.',
  },
  {
    id: 'net',
    name: 'Capture Net',
    material: 'Tumbling derelict satellites',
    deltaVNote: 'Tethered drag / controlled disposal burn after capture.',
    limitation: 'Conceptual only — tether whipping and snags not simulated.',
  },
  {
    id: 'magnetic',
    name: 'Magnetic Collection',
    material: 'Ferromagnetic / cooperative magnetic targets only',
    deltaVNote: 'Non-contact eddy-current detumble before tug.',
    limitation: 'Ineffective on non-ferrous aluminum/carbon fragments.',
  },
];

export default function LabsPage({
  snapshotIndex,
  onPrepareOfflineDemo,
  onResetOfflineDemo,
  offlineStatus,
  onStartTour,
  onExportJson,
  onExportCsv,
  onExportPdf,
}) {
  const [twinMode, setTwinMode] = useState('nominal'); // nominal | missed-burn | telemetry-gap
  const [removalConcept, setRemovalConcept] = useState('arm');
  const [notifPrefs, setNotifPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('orbit-zero-notif-prefs');
      return saved
        ? JSON.parse(saved)
        : {
            enabled: false,
            minSeverity: 'high',
            leadTimeMin: 30,
            quietStart: '23:00',
            quietEnd: '06:00',
          };
    } catch {
      return {
        enabled: false,
        minSeverity: 'high',
        leadTimeMin: 30,
        quietStart: '23:00',
        quietEnd: '06:00',
      };
    }
  });
  const [previewInbox] = useState([
    {
      id: 'preview-1',
      status: 'LOCAL PREVIEW ONLY',
      note: 'No real email/SMS sent. Simulated, historical, expired, and stale results are excluded from outgoing alerts.',
    },
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('orbit-zero-notif-prefs', JSON.stringify(notifPrefs));
    } catch {
      // ignore
    }
  }, [notifPrefs]);

  const anomalyReport = detectSnapshotAnomalies(snapshotIndex?.snapshots ?? []);
  const activeRemoval = REMOVAL_CONCEPTS.find((c) => c.id === removalConcept) ?? REMOVAL_CONCEPTS[0];

  return (
    <section className="table-page labs-page view-fade" aria-labelledby="labs-title">
      <header className="table-page-header">
        <div className="table-page-title-wrap">
          <span className="page-emblem is-debris" aria-hidden="true">
            <FlaskConical size={18} />
          </span>
          <div>
            <div className="inline-title-row">
              <h2 id="labs-title" className="table-page-title">Labs, Offline Demo & Exports</h2>
              <span className="sim-badge is-compact">EDUCATIONAL / EXPERIMENTAL</span>
            </div>
            <p className="table-page-subtitle">
              Isolated software experiments, offline demo cache controls, notification preferences, and mission report exports.
            </p>
          </div>
        </div>
      </header>

      <div className="analytics-grid">
        {/* Offline Demo Manager + Reports */}
        <div className="whatif-card">
          <span className="card-kicker"><HardDrive size={12} /> Offline presentation & reports</span>
          <p className="field-hint">
            Cache app shell, textures, data snapshots, and deterministic fixture for network-free judging. Zero external CDN dependencies or private credentials cached.
          </p>
          <div className="lab-btn-row">
            <button type="button" className="primary-btn" onClick={onPrepareOfflineDemo}>
              <RefreshCw size={14} /> Prepare offline demo
            </button>
            <button type="button" className="secondary-btn" onClick={onResetOfflineDemo}>
              <Trash2 size={14} /> Reset demo
            </button>
            <button type="button" className="secondary-btn" onClick={onStartTour}>
              <Eye size={14} /> 90s guided tour
            </button>
          </div>
          {offlineStatus && <p className="field-hint" role="status">{offlineStatus}</p>}

          <div className="lab-btn-row" style={{ marginTop: 10 }}>
            <button type="button" className="secondary-btn" onClick={onExportPdf}>
              <Download size={13} /> PDF Report
            </button>
            <button type="button" className="secondary-btn" onClick={onExportCsv}>
              <Download size={13} /> CSV Alerts
            </button>
            <button type="button" className="secondary-btn" onClick={onExportJson}>
              <Download size={13} /> JSON Snapshot
            </button>
          </div>
        </div>

        {/* Local Notification Preferences & Preview Inbox */}
        <div className="whatif-card">
          <span className="card-kicker"><Bell size={12} /> Notification preferences (AWS SNS disabled by default)</span>
          <div className="form-row-two" style={{ marginTop: 6 }}>
            <div className="form-field">
              <label htmlFor="np-sev">Minimum severity</label>
              <select
                id="np-sev"
                value={notifPrefs.minSeverity}
                onChange={(e) => setNotifPrefs((p) => ({ ...p, minSeverity: e.target.value }))}
              >
                <option value="high">High (&lt; 5 km)</option>
                <option value="medium">Medium (&lt; 15 km)</option>
                <option value="low">Low (≤ 50 km)</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="np-lead">Lead time (min)</label>
              <input
                id="np-lead"
                type="number"
                min={5}
                max={1440}
                value={notifPrefs.leadTimeMin}
                onChange={(e) => setNotifPrefs((p) => ({ ...p, leadTimeMin: Number(e.target.value) }))}
              />
            </div>
          </div>
          <div className="form-row-two">
            <div className="form-field">
              <label htmlFor="np-qs">Quiet hours start</label>
              <input id="np-qs" type="time" value={notifPrefs.quietStart} onChange={(e) => setNotifPrefs((p) => ({ ...p, quietStart: e.target.value }))} />
            </div>
            <div className="form-field">
              <label htmlFor="np-qe">Quiet hours end</label>
              <input id="np-qe" type="time" value={notifPrefs.quietEnd} onChange={(e) => setNotifPrefs((p) => ({ ...p, quietEnd: e.target.value }))} />
            </div>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={notifPrefs.enabled}
              onChange={(e) => setNotifPrefs((p) => ({ ...p, enabled: e.target.checked }))}
            />
            <span>Opt-in preview notifications (local inbox only; unsubscribe anytime by unchecking)</span>
          </label>
          <div className="bin-detail-box" style={{ marginTop: 6 }}>
            <strong>{previewInbox[0].status}:</strong> {previewInbox[0].note}
          </div>
        </div>

        {/* Virtual Satellite Model (Educational Failure States) */}
        <div className="whatif-card">
          <div className="card-bar-row">
            <span className="card-kicker"><Cpu size={12} /> Virtual satellite model [SIMULATED]</span>
            <div className="isolate-chips">
              {['nominal', 'missed-burn', 'telemetry-gap'].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`filter-chip ${twinMode === m ? 'is-active' : ''}`}
                  onClick={() => setTwinMode(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <p className="field-hint">
            {twinMode === 'nominal'
              ? 'Nominal: Attitude locked, solar power positive, beacon active, orbit follows planned circular path.'
              : twinMode === 'missed-burn'
                ? 'Simulated Missed Maneuver: Planned Δv burn did not fire — spacecraft remains on pre-burn altitude and drifts in phase (~4 km/orbit).'
                : 'Simulated Telemetry Gap: Ground station link silent — last known GP state propagates forward with growing uncertainty.'}
          </p>
          <p className="field-hint">
            A true operational digital twin would require authentic real-time spacecraft bus telemetry, thruster logs, and attitude quaternions.
          </p>
        </div>

        {/* Fictional Debris Removal Sandbox */}
        <div className="whatif-card">
          <div className="card-bar-row">
            <span className="card-kicker"><Magnet size={12} /> Debris-removal sandbox [FICTIONAL]</span>
            <div className="isolate-chips">
              {REMOVAL_CONCEPTS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`filter-chip ${removalConcept === c.id ? 'is-active' : ''}`}
                  onClick={() => setRemovalConcept(c.id)}
                >
                  {c.id === 'arm' ? 'Arm' : c.id === 'net' ? 'Net' : 'Magnetic'}
                </button>
              ))}
            </div>
          </div>
          <div className="bin-detail-box">
            <strong>{activeRemoval.name}</strong>
            <div>Target class: {activeRemoval.material}</div>
            <div>Disposal note: {activeRemoval.deltaVNote}</div>
            <div style={{ opacity: 0.8 }}>{activeRemoval.limitation}</div>
          </div>
          <p className="field-hint" style={{ marginTop: 6 }}>
            Isolated from the real catalog. Does not claim physical validation.
          </p>
        </div>

        {/* Statistical Anomaly Baseline + Disabled SageMaker Config */}
        <div className="whatif-card" style={{ gridColumn: '1 / -1' }}>
          <span className="card-kicker"><Wrench size={12} /> Experimental snapshot anomaly baseline (separate from screening bands)</span>
          <p className="field-hint" style={{ marginTop: 4 }}>
            Status: <strong>{anomalyReport.status}</strong> — {anomalyReport.note}{' '}
            Optional SageMaker training configuration lives disabled at <code>infra/sagemaker-disabled-config.json</code> (no jobs launched).
          </p>
        </div>
      </div>
    </section>
  );
}
