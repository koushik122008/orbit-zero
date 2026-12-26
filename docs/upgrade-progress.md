# Orbit Zero 2.0 — Upgrade Progress

Working locally in `c:\Users\koush\Downloads\orbit` (no push, no paid AWS deployment, no hardware).

## Measured Comparison: Baseline vs Final Build
| Asset | Baseline | Orbit Zero 2.0 | Delta |
| --- | --- | --- | --- |
| `dist/index.html` | 0.89 kB | 0.99 kB | +0.10 kB |
| `dist/assets/screeningWorker-*.js` | 26.39 kB | 33.41 kB | +7.02 kB |
| `dist/assets/index-*.css` | 50.68 kB | 64.23 kB | +13.55 kB |
| `dist/assets/OrbitalWhale-*.js` (lazy) | 64.50 kB | 63.90 kB | −0.60 kB |
| `dist/assets/index-*.js` | 990.17 kB | 1,093.08 kB | +102.91 kB (+32.1 kB gzip) |

- **Catalog size**: `2,700` CelesTrak GP JSON objects (`17` satellites, `2,683` debris; `2,699` propagate cleanly).
- **Screening worker timing** (measured in browser on `1440×900` with demo threat): `~2.6 s` over full 24h horizon including sub-second golden-section refinement.
- **Automated tests (`npm test`)**: **15 / 15 PASSED** (`~414 ms`).
- **Browser console / network errors**: **0 console errors, 0 failed network requests (`>= 400`)** across `1440×900`, `768×1024`, and `390×844`.

## Milestone Checklist & Verification Status
- [x] **M1 — Trustworthy Data, Space Weather & Shared UTC Clock** — Verified (`scripts/refresh-gp-data.mjs --status`, real NOAA SWPC `Kp = 1`, snapshot archive index, shared UTC + IST `ClockBar`).
- [x] **M2 — Screening Engine & IndexedDB History** — Verified (`15/15` unit tests including `(10*(t-0.37), 1.5, 0)`, exact `5/15/50 km` boundaries, 2 passes per pair, result `#41+` in history store, explicit active satellite typing, NORAD deduplication).
- [x] **M3 — Encounter Workspace & Replay** — Verified in browser (`DEMO-THREAT-SIM` at `1.500 km`, `8.57 km/s`, `415.4 km` alt, `"Insufficient data"` probability, magnified local 3D view + scale bar, SVG separation chart + accessible table toggle, replay controls).
- [x] **M4 — What-if Lab** — Verified in browser & unit tests (Sriharikota preset, fixed threat, `Identical (Clone A→B)` deltas = `0`, impossible inclination rejected, idealized Hohmann + Tsiolkovsky Δv estimate).
- [x] **M5 — Earth, Debris & Observer Tools** — Verified in browser & unit tests (`2,699 valid | Reconciled ✓`, bin breakdown, date-line-safe ground track, Bengaluru passes, NOAA SWPC `Kp 1`, footprint & eclipse indicator, snapshot archive).
- [x] **M6 — Offline PWA, Guided Tour & Reports** — Built & rendered (`manifest.webmanifest`, versioned `sw.js`, `Prepare offline demo` / `Reset demo`, 90s guided tour, print-PDF/CSV/JSON exporters). *(Note: offline hard-refresh after disconnecting real network was not toggled inside the sandboxed browser; Service Worker + Cache Storage code is wired for production HTTP/HTTPS hosts.)*
- [x] **M7 — Ask Orbit Zero & Anomaly Baseline** — Verified in browser (all canonical offline deterministic questions return exact computed answers with source, time, scope, and simulation labels; single-snapshot anomaly baseline refuses to invent trends).
- [x] **M8 — Optional AWS Services, Notification Adapters & Labs** — Verified via mocked contract tests (`server/local-api.mjs`, `server/adapters/awsAdapters.mjs`, ownership isolation, duplicate suppression, simulated/historical/stale/expired exclusion, `LabsPage`, `infra/sagemaker-disabled-config.json`). Live AWS deployment of new adapters not run (disabled by default; requires explicit approval).
- [x] **M9 — Tests, Performance Audit & Documentation** — Completed (`docs/architecture.md`, `docs/demo-script-90s.md`, `tests/screening.test.mjs`, `tests/v2-features.test.mjs`).
