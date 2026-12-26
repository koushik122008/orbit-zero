# Orbit Zero 2.0 — software implementation prompt

Work in the existing local checkout of [koushik122008/orbit-zero](https://github.com/koushik122008/orbit-zero). Implement and test this upgrade in place. Keep the name Orbit Zero. Preserve the user's changes and working features. Leave all hardware, electronics, FPGA, firmware and physical controllers out of scope.

## The experience to build

A judge opens a cached demo, selects a simulated satellite launched from Sriharikota, sees a close pass, follows the two objects on a timeline, and compares a second orbit. In under 90 seconds the judge should be able to answer three questions.

- How close do the two objects get, and when?
- What changes if the simulated orbit changes?
- Which numbers come from a catalog, which are computed, and which are simulated?

Make this path work without cloud credentials or a network connection after the demo has been prepared. Keep the normal catalog experience equally usable. The product is an educational tool for space situational awareness. Describe close passes as screening alerts. Never present a simulated event as an observed incident or issue instructions to real spacecraft.

## How to work

1. Start by reading the workspace guidance, including `.agents/skills/orbit-data/SKILL.md` and `.agents/skills/frontend-design/SKILL.md`. Use the installed React, Three.js, visualization, testing and AWS skills where relevant. Check examples against the packages actually installed. This project uses React, Vite, plain Three.js, satellite.js, JavaScript and Web Workers. Keep that architecture unless a measured problem justifies a change. Preserve the lockfile and avoid unrelated upgrades.
2. Inspect Git status, npm scripts, existing cached data, routing in `src/App.jsx`, the components and scenes, propagation and simulation services, screening worker and both refresh scripts. Establish a baseline build, smoke-test the current screens, and capture screenshots and timings when possible. Reuse working code. Keep the dashboard, satellite and debris tables, launch simulator, asteroids, launches, staged threat, object inspector and Orbital Whale.
3. Write a short checklist in `docs/upgrade-progress.md` with each milestone and its acceptance checks. Then implement the first working feature immediately. Work through every milestone in order. Build, run focused tests, fix regressions and update the checklist after each. Continue through the backlog without waiting for approval between routine steps. If a service is unavailable, finish its local path, test the integration against fixtures and identify what remains unverified.
4. Make local changes only. Do not push, deploy, provision paid resources, send real notifications, use personal credentials or replace user data. Keep secrets on the server and out of Vite client variables, browser storage, logs, screenshots and exports. Supply example configuration with placeholders. Inspect any external setup script before running it.

## 1. Establish trustworthy data and a shared clock

- Continue using CelesTrak GP JSON with satellite.js `json2satrec` and SGP4, NASA NeoWs for near-Earth objects and Launch Library 2 for launch schedules. Keep asteroids separate from Earth-orbit screening. Add a timestamped space-weather feed from a documented public source such as NOAA SWPC. Verify endpoint terms, units and refresh limits before integration.
- Add a local scheduled refresh process and a manual refresh action that reports the next permitted refresh. Enforce a minimum two-hour interval per CelesTrak feed across repeated requests and concurrent jobs. Keep provider-specific limits, timeouts and backoff. Write caches atomically. Track each group's last successful fetch, most recent attempt, last error and record count. Retain previous valid data on partial failures without changing its success time. Display object element epoch separately from download time.
- Expand the selectable catalog to additional active satellite groups. Deduplicate by NORAD ID while retaining group membership. Assign object types explicitly. The current worker treats every group outside stations as debris. Correct that before adding groups. Keep full catalog browsing separate from the smaller monitored set. Let users choose which satellites to screen, label scope and report excluded or invalid records.
- Add one UTC clock for the globe, simulation, charts, replay, heatmap and predictions. Give users pause, step, reverse, speed, scrub, jump to closest approach and Return to now. Retain state across navigation. Keep feed freshness, real notifications and actual launch schedules tied to wall time. Show UTC and optional local time including Asia/Kolkata.
- Archive versioned snapshots with retention controls and a date picker. Distinguish catalog-based estimates, forward predictions, archived replay, simulated scenarios and offline data. Mark gaps where no snapshot exists. Never present backward extrapolation as an archived observation.

**Pass when** pausing a launch at accelerated playback and switching screens preserves its state. A failed group refresh keeps its old timestamp. A newly added active satellite stays classified as a satellite. A stale or failed scan cannot display a successful all-clear.

## 2. Improve the screening engine

Work primarily in `src/services/screeningMath.js`, `src/workers/screeningWorker.js` and related tests. Keep the default 24-hour horizon, altitude filtering, 60-second scan with relative-segment interpolation, 120 km candidate gate, one-second refinement within ±90 seconds and final 50 km alert threshold as a reproducible baseline.

- Preserve distinct close passes for the same object pair. Collect plausible local minima, merge duplicate candidate windows carefully, include endpoints and refine each distinct encounter. Do not reduce an entire day to a single minimum per pair.
- Add bounded adaptive sub-second minimization of squared relative distance around each candidate. Re-evaluate both positions at the same instant and in the same coordinate frame. Test invalid propagation, missing samples and window edges. Do not interpolate through missing states. Explain numerical tolerance separately from orbital prediction uncertainty.
- Compute time of closest approach (TCA), miss distance, relative speed from the difference of velocity vectors, altitude, IDs, data ages, source, run ID, coverage and simulation flags. Expose the existing bands as configurable screening thresholds. Defaults are high below 5 km, medium from 5 to below 15 km, low from 15 through 50 km, and no alert above 50 km.
- Include uncertainty metadata when available. Display “Insufficient data” for collision probability unless compatible state uncertainty, object sizes or combined hard-body radius, a documented method and independent validation are available. Never infer a probability from distance, a severity label or AI output.
- Keep calculations off the UI thread. Reuse propagation results, partition large workloads, avoid duplicate pairs, report progress, support cancellation, reject stale worker results and restart scans after relevant changes. Debounce timeline dragging. Run rolling updates in current-time mode. Separate a completed run with zero alerts from a running, failed or incomplete scan.
- Replace the 40-result truncation with a searchable, filterable, paginated history backed by local storage suitable for structured data, such as IndexedDB. Keep all results within a stated retention policy. Separate upcoming and past events. Support sorting by TCA, severity and separation. A past encounter must stop showing “now”.

**Pass when** the tests detect two passes of one pair, retain and retrieve result 41, classify exact thresholds correctly and distinguish a scan error from a clear result. Use a synthetic relative position in km of (10 × (t − 0.37), 1.5, 0), with t in seconds from 0 to 1. Verify that refinement finds 0.37 s and 1.5 km within 0.01 s and 0.01 km for this mathematical fixture. Report separately how real catalog estimates were checked.

## 3. Make a close pass easy to explain

- Select an alert to open an encounter workspace. Preserve the existing orbit highlights. Show both names, IDs, sources, epochs, altitude, separation, relative speed, TCA, severity reason, analysis window and probability availability. Use text and icons alongside color.
- Keep the large Earth view for context. Add a magnified local view with a scale bar so a kilometre-scale miss is visible. Animate both positions at the same displayed time. Label any exaggerated object sizes. Drive the objects from the orbital model at the selected time. Reserve decorative animation for the camera and interface. Give Play, Pause, ±1 second, slow motion, Jump to TCA and Reset controls.
- Plot distance versus time in an accessible interactive chart. Link the cursor, numeric readouts, globe and replay in both directions. Mark closest approach and thresholds. Offer a keyboard-accessible table. Show missing samples as gaps.
- Reuse the existing staged threat calculation with a deterministic demo seed. Keep the SIMULATED badge on the alert, replay, assistant response and report. Calculate every value through the normal engine. Keep staged events out of real notifications and catalog history.
- Preserve Orbital Whale as a fictional training game. Keep its serious-alert pause, dashboard handoff, resume and dismissal behavior. Ensure historical playback cannot repeatedly fire live warnings.

**Pass when** scrubbing updates both views and the graph consistently, replay works twice without expanding the alert list, and clearing a demo removes its synthetic objects without affecting catalog records.

## 4. Build a What-if lab

- Reuse the launch simulator, six existing launch sites, altitude and inclination validation and simplified ascent model. Offer a Sriharikota preset at 500 km and 45° inclination, clearly marked SIMULATED. Show any assumptions behind the simplified orbit.
- Clone a baseline as scenario B. Let users vary altitude, inclination, launch time and site. Validate inputs, overlay both paths, compare period, orbital speed, minimum separation, TCA, pass count and severity changes. Save, rename, duplicate, reset and export scenarios. Keep baseline A unchanged.
- Freeze the same catalog snapshot, clock, screening interval and reference debris trajectory across A and B. Never regenerate the threat to chase the modified spacecraft. Screen each scenario against the full selected set and flag any new close passes, even if the original separation improves. Offer a comparison that isolates one changed variable.
- Provide a simplified educational delta-v and propellant estimate only for modeled changes with adequate inputs. Show model, assumptions, units, spacecraft mass, specific impulse and limitations. Distinguish two alternative launches from an in-orbit transfer. For unsupported cases show why an estimate is unavailable.

**Pass when** identical scenarios yield identical results, the threat stays fixed after changing B, impossible inputs are explained and resetting B restores the original comparison.

## 5. Add Earth, debris and observer tools

- Create a 3D debris concentration layer with altitude, group, time and object-type filters. Use equal-volume cells or disclose how counts were normalized. Provide a low-to-high accessible legend with numerical bounds and actual counts. Show a latitude/longitude or altitude breakdown for a selected bin. Distinguish selected-catalog density from collision probability. Include a 2D fallback.
- Compare archived debris counts over time with consistent filters. Annotate changes in catalog coverage. Show the available date range and avoid inventing a historical trend from a single snapshot.
- Add ground tracks with correct Earth rotation and date-line breaks. Offer a city or coordinates input with Bengaluru as a preset. Ask for geolocation only on request. Calculate rise, maximum elevation and set for an observer. Distinguish above-horizon passes from potential optical visibility. State sunlight, observer darkness and weather limitations.
- Add a time-dependent day/night boundary, shadow and eclipse indication, and a simulated communications footprint with adjustable minimum elevation. Label geometric coverage separately from actual service or radio reception. Show space-weather readings with source, observation time and unavailable states.
- Preserve search, selection and filter context between the tables, globe and details. Add watchlists by NORAD ID. Provide low-power graphics, progressive loading, GPU buffer reuse, sensible pixel-ratio limits, disposal on navigation and a useful fallback for unsupported WebGL.

**Pass when** the heatmap totals reconcile with valid filtered records, date-line crossings draw correctly, orbital positions track time changes and the catalog remains usable without WebGL.

## 6. Design the interface and the offline presentation

- Keep Earth as the visual focus. On desktop, use compact navigation on the left, an expansive globe, contextual analysis on the right and a shared timeline along the bottom. Use a larger comparison layout for encounters. On mobile, place details in an accessible bottom sheet with an explicit close control. Make key actions usable without hover.
- Use deep navy, quiet graphite panels, bright readable text, cyan for selected orbits and amber or red for warnings. Use tabular numerals and consistent distances, speeds, dates and time zones. Prefer restrained motion tied to user actions. Avoid decorative clutter, fake telemetry and unrelated landing pages. Respect keyboard focus, reduced motion, contrast and non-color cues.
- Build a responsive installable web app with offline support. Cache the app shell, essential textures, local fonts, worker assets, validated demo snapshot and deterministic fixture. Version the caches. Provide “Prepare offline demo”, storage status, last update and “Reset demo”. Support a local production preview without external CDN dependencies. Keep private or credential-bearing responses out of public caches.
- Add a guided presentation sequence from the Sriharikota preset through a simulated encounter, replay, What-if comparison and report. Allow skipping any step. Provide PDF mission reports and CSV/JSON downloads with object identity, units, source, timestamps, scenario parameters, filters, uncertainty, method, run status and simulation labels. Verify exported values against the active run.

**Pass when** after preparation a hard refresh with the network disabled still completes the entire demonstration, including an export. Check keyboard navigation and widths of 390, 768 and 1440 pixels. Inspect the resulting screenshots and correct clipping, overlap and unreadable values.

## 7. Add an assistant that can show its evidence

- Implement an Ask Orbit Zero panel with read-only, validated tools for object lookup, positions at a requested time, closest screened encounters, debris counts by altitude range, alert explanations and scenario comparisons. Reuse application calculations. Keep model-generated text separate from numbers computed by the application.
- Support “Where is the ISS now?”, “Which monitored pair passes closest in the next 24 hours?”, “How many tracked fragments are between 750 and 850 km?”, “Why did this alert appear?” and “What changed between A and B?” Include time, source, scope, simulation status and a link that opens the corresponding record or chart.
- Provide an offline query mode for these questions using deterministic handlers. Label that mode clearly. Add an optional server-side Amazon Bedrock integration for natural-language parsing and explanations. Validate tool arguments, treat feed text as data, limit requests and fall back gracefully. Never allow the assistant to deploy, send alerts, change missions or invent details.
- For experimental anomaly detection, compare archived snapshots, flag unusual changes and explain the baseline and missing-data effects. Use a transparent statistical baseline. Only enable a learned ranker with sufficient labeled data, separate time-based evaluation and reported metrics. Keep experimental rankings separate from physical screening bands.

**Pass when** the same question and run produce the same numbers in the chart, export and assistant. Missing data gets a clear explanation. Disabling the AI provider leaves the five local questions usable.

## 8. Add optional AWS services and notifications

Implement testable adapters, a local API and infrastructure as code. Keep cloud integration disabled by default and the full local workflow independent of AWS. Verify current service and SDK behavior against official documentation. Make region and model configurable. Include setup, estimated cost drivers, resource limits and teardown instructions. Validate templates locally without deploying.

| Component | Implementation goal |
| --- | --- |
| EventBridge and Lambda | Schedule provider-aware refreshes with locking, retries and partial-failure reporting. |
| S3 | Store private versioned snapshots and reports with a retention policy. |
| DynamoDB | Persist per-user missions, watchlists, preferences, run summaries and alert history with pagination. |
| EC2 | Provide an optional queued worker for larger catalog screening with cancellation, progress and bounded concurrency. Leave it off by default. |
| Amazon SNS | Support opt-in email and optional SMS through a server adapter. Add an in-app inbox and opt-in web push where supported. |
| Amazon Bedrock | Ground explanations in read-only application data using a server-side adapter. |

- Protect private data with authenticated access and ownership checks. Use narrowly scoped permissions, server-side secrets, validation, rate limits and redacted logs. Provide local development mode and automated tests for access boundaries.
- Include user-configurable severity, monitored objects, lead time, quiet hours, unsubscribe, duplicate suppression and an auditable notification history. Exclude simulated, historical, expired and stale results from outgoing alerts. Use a local preview inbox during development. Never send a real notification during tests.

**Pass when** local adapters and mocked cloud contracts pass, repeated runs do not create duplicate messages, one user's data cannot be read by another, and missing configuration is clearly explained.

## Additional software experiments

After the core experience works, keep these earlier research ideas in a separate Labs section with explicit educational labels. The primary demo must remain usable if all experiments are disabled.

- Let a saved mission act as a virtual satellite model. Compare nominal and simulated failure states, including a missed maneuver or telemetry gap. Explain the model assumptions and where authentic telemetry would be required for a full digital twin.
- Add a fictional debris-removal sandbox that visually compares conceptual robotic capture, nets, magnetic collection of suitable materials and a simplified disposal trajectory. Keep the experiment isolated from the real catalog and avoid claiming physical validation.
- Provide a browser-based immersive training view with mouse, touch and keyboard controls, including a guided explanation of the selected encounter. Keep device integrations and headset requirements out of scope.
- Provide an optional, disabled SageMaker training configuration for the anomaly experiment only if the data and validation requirements in milestone 7 are satisfied. Include a local evaluation path. Never launch a training job during development.

## 9. Complete and verify

- Provide repeatable unit, integration and browser tests. Include fixed-time orbital reference cases from an independent published source with the same epoch, frame and compatible elements. Document tolerances, errors and any references still unavailable. Keep runtime ingestion in GP JSON. Separate software correctness from operational validation.
- Cover malformed data, duplicate IDs, partial refreshes, same-pair multiple encounters, zero relative motion, high-speed crossings, horizon endpoints, exact 5/15/50 km boundaries, stale results, scenario reset, offline recovery, report accuracy and the game-to-dashboard round trip.
- Compare baseline and final build size, screening time, memory and animation performance on the same device and dataset. Record the browser, catalog size, monitored subset and test conditions. Report measured results only. Check the browser console and network panel for errors.
- Document install, development, build, tests, refresh, offline preparation, AWS configuration, limitations, a simple architecture diagram and a 90-second demo script. Explain how to reproduce the mathematics to a hackathon judge. Include screenshots, sample exports and a test summary with each result marked passed, failed or unverified.
- Make one final pass through every visible control. Remove dead controls, placeholder success states and fabricated statistics. Run the production build and all available tests again. Return a concise list of implemented changes, files affected, commands to run locally, evidence and remaining blockers. If interrupted, resume from the first unchecked item in the progress file.

Begin by inspecting the codebase and taking the baseline. Continue into implementation in the same session.
