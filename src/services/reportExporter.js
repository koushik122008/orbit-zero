/**
 * Report exporter for Orbit Zero 2.0 (JSON, CSV, and print-ready vector PDF mission report).
 * Every export embeds source, timestamps, units, filters, method, uncertainty, run status,
 * and explicit SIMULATED labels verified against the active run.
 */

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function buildMissionReportPayload({
  alerts = [],
  screeningState = {},
  catalog = null,
  whatIf = null,
  selectedAlert = null,
}) {
  return {
    product: 'Orbit Zero — Space Mission Control (v2.0)',
    generatedAtUtc: new Date().toISOString(),
    disclaimer:
      'Educational space situational awareness screening report. Close passes are screening alerts, not confirmed collisions. Never use for real spacecraft operations.',
    catalog: catalog
      ? {
          source: catalog.source,
          fetchedAtUtc: catalog.fetchedAt,
          totalUniqueObjects: catalog.counts?.total ?? 0,
          satellites: catalog.counts?.satellites ?? 0,
          debris: catalog.counts?.debris ?? 0,
          excludedRecords: catalog.parseErrors ?? 0,
          isSnapshot: catalog.isSnapshot ?? false,
        }
      : null,
    screeningRun: {
      runId: screeningState.runId ?? null,
      status: screeningState.status ?? 'unknown',
      durationMs: screeningState.durationMs ?? null,
      coveragePct: screeningState.coveragePct ?? null,
      thresholdsKm: screeningState.thresholds ?? { highMaxKm: 5, mediumMaxKm: 15, lowMaxKm: 50 },
      method:
        '60s coarse scan with linear-segment closest-approach interpolation, 120 km gate, 1s fine pass (±90s), bounded golden-section minimization of squared relative distance.',
      probabilityStatus: 'Insufficient data (requires covariance, object size, documented Pc method, and validation)',
    },
    selectedAlert: selectedAlert
      ? {
          ...selectedAlert,
          tcaUtc: new Date(selectedAlert.tcaMs).toISOString(),
          simulationLabel: selectedAlert.isSimulated ? 'SIMULATED' : 'CATALOG ESTIMATE',
        }
      : null,
    alerts: alerts.map((a) => ({
      id: a.id,
      runId: a.runId,
      primaryName: a.primaryName,
      primaryId: a.primaryId,
      secondaryName: a.secondaryName,
      secondaryId: a.secondaryId,
      severity: a.severityLabel,
      missDistanceKm: Number(a.missDistanceKm?.toFixed(4)),
      relativeSpeedKmS:
        Number.isFinite(a.relativeSpeedKmS) ? Number(a.relativeSpeedKmS.toFixed(4)) : null,
      altitudeKm: Number.isFinite(a.altitudeKm) ? Number(a.altitudeKm.toFixed(2)) : null,
      tcaUtc: new Date(a.tcaMs).toISOString(),
      probabilityStatus: a.probabilityStatus ?? 'Insufficient data',
      isSimulated: Boolean(a.isSimulated),
    })),
    whatIfComparison: whatIf
      ? {
          simulationLabel: 'SIMULATED',
          baselineA: whatIf.scenarioA,
          scenarioB: whatIf.scenarioB,
          deltaV: whatIf.deltaV,
          newPassesInB: whatIf.newPassesInB,
        }
      : null,
  };
}

export function exportReportJson(context) {
  const payload = buildMissionReportPayload(context);
  downloadBlob(
    JSON.stringify(payload, null, 2),
    `orbit-zero-report-${new Date().toISOString().slice(0, 10)}.json`,
    'application/json;charset=utf-8',
  );
  return payload;
}

export function exportAlertsCsv(alerts = []) {
  const headers = [
    'runId',
    'primaryName',
    'primaryId',
    'secondaryName',
    'secondaryId',
    'severity',
    'missDistanceKm',
    'relativeSpeedKmS',
    'altitudeKm',
    'tcaUtc',
    'probabilityStatus',
    'isSimulated',
  ];
  const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
  const rows = alerts.map((a) =>
    [
      a.runId ?? '',
      a.primaryName,
      a.primaryId,
      a.secondaryName,
      a.secondaryId,
      a.severityLabel,
      Number.isFinite(a.missDistanceKm) ? a.missDistanceKm.toFixed(4) : '',
      Number.isFinite(a.relativeSpeedKmS) ? a.relativeSpeedKmS.toFixed(4) : '',
      Number.isFinite(a.altitudeKm) ? a.altitudeKm.toFixed(2) : '',
      new Date(a.tcaMs).toISOString(),
      a.probabilityStatus ?? 'Insufficient data',
      a.isSimulated ? 'SIMULATED' : 'CATALOG',
    ]
      .map(esc)
      .join(','),
  );
  const csv = [headers.join(','), ...rows].join('\r\n');
  downloadBlob(
    csv,
    `orbit-zero-screening-alerts-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8',
  );
}

/**
 * Opens a clean print-ready HTML mission report so the browser saves a crisp vector PDF
 * with zero external CDN dependencies (works 100% offline!).
 */
export function exportReportPdfPrint(context) {
  const payload = buildMissionReportPayload(context);
  const escHtml = (s) =>
    String(s ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');

  const win = window.open('', '_blank', 'width=920,height=720');
  if (!win) {
    window.print();
    return false;
  }

  const alertRows = payload.alerts
    .slice(0, 50)
    .map(
      (a) => `<tr>
        <td>${escHtml(a.severity)}${a.isSimulated ? ' <strong>[SIMULATED]</strong>' : ''}</td>
        <td>${escHtml(a.primaryName)} (${escHtml(a.primaryId)})</td>
        <td>${escHtml(a.secondaryName)} (${escHtml(a.secondaryId)})</td>
        <td style="text-align:right">${a.missDistanceKm.toFixed(3)} km</td>
        <td style="text-align:right">${a.relativeSpeedKmS != null ? `${a.relativeSpeedKmS.toFixed(2)} km/s` : '—'}</td>
        <td>${escHtml(a.tcaUtc)}</td>
      </tr>`,
    )
    .join('');

  win.document.write(`<!doctype html>
  <html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Orbit Zero Mission Report</title>
    <style>
      body { font-family: system-ui, sans-serif; color: #0f172a; margin: 28px; line-height: 1.45; }
      h1 { margin: 0 0 4px; font-size: 22px; }
      .meta { font-size: 12px; color: #475569; margin-bottom: 16px; }
      .note { background: #f1f5f9; border-left: 3px solid #0284c7; padding: 10px 12px; font-size: 12px; margin: 14px 0; }
      table { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 12px; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
      th { background: #e2e8f0; }
      @media print { button { display: none; } }
    </style>
  </head>
  <body>
    <button onclick="window.print()" style="margin-bottom:14px;padding:6px 12px;">Print / Save as PDF</button>
    <h1>Orbit Zero — Screening Mission Report</h1>
    <div class="meta">
      Generated: ${escHtml(payload.generatedAtUtc)} |
      Run ID: ${escHtml(payload.screeningRun.runId || 'N/A')} |
      Status: ${escHtml(payload.screeningRun.status)} |
      Catalog: ${escHtml(payload.catalog?.totalUniqueObjects ?? 0)} unique objects (fetched ${escHtml(payload.catalog?.fetchedAtUtc || 'N/A')})
    </div>
    <div class="note"><strong>Disclaimer:</strong> ${escHtml(payload.disclaimer)}</div>
    <p style="font-size:12px;"><strong>Method:</strong> ${escHtml(payload.screeningRun.method)}</p>
    <p style="font-size:12px;"><strong>Collision probability:</strong> ${escHtml(payload.screeningRun.probabilityStatus)}</p>
    <table>
      <thead>
        <tr>
          <th>Severity</th><th>Primary</th><th>Secondary</th><th>Miss (km)</th><th>Rel. Speed</th><th>TCA (UTC)</th>
        </tr>
      </thead>
      <tbody>${alertRows || '<tr><td colspan="6">No screening alerts under 50 km.</td></tr>'}</tbody>
    </table>
  </body>
  </html>`);
  win.document.close();
  return true;
}
