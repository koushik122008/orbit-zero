# Orbit Zero 2.0 — 90-Second Judge Demo Script

Works **100% offline** after running **Labs & Offline → Prepare offline demo**.

1. **0:00–0:15 — Trustworthy Data & Shared Clock (`Main Dashboard`)**
   - Point out the rotating 3D Earth with `2,700` CelesTrak GP JSON objects, NOAA SWPC Kp index, Launch Library 2 countdowns, and the bottom **shared UTC + IST clock bar**.
   - Answer: *"Which numbers are catalog vs computed vs simulated?"* → GP JSON (`CelesTrak`) + SGP4 propagation (`satellite.js`) vs explicit `SIMULATED` badges.
2. **0:15–0:30 — Sriharikota Launch (`Launch Satellite`)**
   - Preset: **Satish Dhawan (Sriharikota)**, `500 km`, `45°` (`SIMULATED`). Click **Launch (Simulated)**.
   - Show solid cyan travelled path, dashed amber next orbit, and physical inclination check (`< 13.7°` rejected).
3. **0:30–0:55 — Close Pass & Replay (`Dashboard → Alerts → Encounter Workspace`)**
   - Click **Stage a demo threat** (`SIMULATED`, deterministic `~1.5 km` crossing debris).
   - Click the alert to open the **Encounter Workspace**.
   - Answer: *"How close and when?"* → Show exact **miss distance (`km`), relative speed (`km/s`), TCA (UTC + IST), `"Insufficient data"` for probability**, magnified local 3D view with km scale bar, and scrub the SVG distance-vs-time chart.
4. **0:55–1:15 — Compare a Second Orbit (`What-if Lab`)**
   - Show Baseline A (`500 km / 45°`) vs Scenario B (`530 km / 45°`) against the **exact same frozen threat**.
   - Answer: *"What changes if the orbit changes?"* → Show new min separation, flagged new passes, and idealized Hohmann Δv + Tsiolkovsky propellant estimate.
5. **1:15–1:30 — Grounded Assistant & Report (`Ask Orbit Zero` & `Labs & Offline`)**
   - Click *"Which monitored pair passes closest in the next 24 hours?"* (deterministic offline tool citing exact source/time/run ID).
   - Export a verified **PDF, CSV, or JSON report** — identical numbers across chart, assistant, and export.
