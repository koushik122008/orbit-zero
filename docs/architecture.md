# Orbit Zero 2.0 — Architecture & Math Guide

```mermaid
flowchart LR
  subgraph Data["Cached Public Feeds (Offline-Ready)"]
    CT["CelesTrak GP JSON (2h cooldown)"]
    NW["NASA NeoWs (7-day NEOs)"]
    LL["Launch Library 2 (15 upcoming)"]
    SW["NOAA SWPC (Kp index)"]
  end

  subgraph Browser["Orbit Zero 2.0 Web App"]
    Clock["Shared UTC ClockContext"]
    Cat["orbitCatalog.js (dedupe + explicit types)"]
    Worker["screeningWorker.js (24h 60s -> 1s -> golden-section)"]
    IDB["alertHistoryStore.js (IndexedDB, no 40-item cap)"]
    Globe["Three.js Earth + GP Points"]
    Enc["EncounterWorkspace + Local 3D Replay + SVG Chart"]
    WhatIf["WhatIfLab (Fixed Threat + Δv)"]
    Obs["AnalyticsPage (Shell Density + Ground Tracks + Bengaluru)"]
    Ask["Ask Orbit Zero (Read-Only Deterministic Tools)"]
    Whale["Orbital Whale (Lazy Fictional Game)"]
  end

  Data --> Cat
  Cat --> Worker
  Worker --> IDB
  Clock --> Globe & Enc & Obs & Ask
  Cat --> Globe & Enc & WhatIf & Obs & Ask
  Worker --> Enc & Ask & Whale
```

## Reproducing the Screening Mathematics
1. **Orbital Propagation**: `satellite.js` `json2satrec` consumes CelesTrak GP JSON (never TLE) in ECI frame. Earth sidereal rotation uses `satellite.gstime(date)`.
2. **Coarse Screening**: 60 s steps over 24 h (`1,441` samples). For each valid adjacent pair of samples, computes minimum distance along the linear relative-position segment (`d_seg`) so fast LEO crossings (`10–15 km/s`) cannot step over the `120 km` candidate gate. Never interpolates through missing samples.
3. **Distinct Pass Preservation**: Extracts true local minima + horizon endpoints, merging adjacent hits inside a 3-minute window while preserving multiple distinct passes for the same pair.
4. **Sub-Second Refinement**: Runs 1 s sampling (`±90 s`), then bounded **golden-section minimization** of squared relative distance (`tol = 1e-4 s`, max 48 iterations) evaluating both objects at the exact same instant and ECI frame.
   - Verified fixture: `(10 × (t − 0.37), 1.5, 0)` → finds `0.37 s` and `1.5 km` within `0.01 s` and `0.01 km`.
5. **Relative Speed**: Vector magnitude `|v_secondary − v_primary|` (km/s) at TCA.
6. **Probability Policy**: Displays **`Insufficient data`** unless compatible covariance/uncertainty, object sizes, documented Pc method, and independent validation exist. Never inferred from distance.
