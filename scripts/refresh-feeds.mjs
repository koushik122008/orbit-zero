import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(PROJECT_ROOT, '.env');
const DATA_DIR = path.join(PROJECT_ROOT, 'public', 'data');
const ASTEROIDS_PATH = path.join(DATA_DIR, 'asteroids-cache.json');
const LAUNCHES_PATH = path.join(DATA_DIR, 'launches-cache.json');
const SPACE_WEATHER_PATH = path.join(DATA_DIR, 'space-weather-cache.json');

const TIMEOUT_MS = 25000;

async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function loadDotEnv() {
  const vars = {};
  try {
    const raw = await fs.readFile(ENV_PATH, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      vars[key] = val;
    }
  } catch {
    // .env optional; script falls back cleanly to DEMO_KEY for NeoWs
  }
  return vars;
}

async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function fetchJson(url, headers = {}, attempt = 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OrbitZero-MissionControl/2.0 (local feed cache refresh)',
        Accept: 'application/json',
        ...headers,
      },
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      return fetchJson(url, headers, attempt + 1);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function formatDateIso(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function refreshAsteroids(apiKey) {
  const existing = await readJsonSafe(ASTEROIDS_PATH);
  const start = new Date();
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const startDate = formatDateIso(start);
  const endDate = formatDateIso(end);
  const nowIso = new Date().toISOString();

  const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${startDate}&end_date=${endDate}&api_key=${encodeURIComponent(apiKey)}`;

  try {
    const data = await fetchJson(url);
    const byDate = data?.near_earth_objects;
    if (!byDate || typeof byDate !== 'object') {
      throw new Error('Unexpected NeoWs response format.');
    }

    const items = [];
    for (const [dateKey, list] of Object.entries(byDate)) {
      if (!Array.isArray(list)) continue;
      for (const neo of list) {
        const approach = neo.close_approach_data?.[0] ?? {};
        const diamM = neo.estimated_diameter?.meters ?? {};
        const rawName = String(neo.name ?? 'Unnamed NEO').trim();
        const cleanName =
          rawName.startsWith('(') && rawName.endsWith(')')
            ? rawName.slice(1, -1).trim()
            : rawName;
        items.push({
          id: String(neo.id),
          name: cleanName,
          approachDate: approach.close_approach_date ?? dateKey,
          approachDateFull: approach.close_approach_date_full ?? dateKey,
          epochMs:
            typeof approach.epoch_date_close_approach === 'number'
              ? approach.epoch_date_close_approach
              : Date.parse(`${dateKey}T00:00:00Z`),
          missDistanceKm: Number(approach.miss_distance?.kilometers ?? NaN),
          missDistanceLunar: Number(approach.miss_distance?.lunar ?? NaN),
          relativeVelocityKmS: Number(
            approach.relative_velocity?.kilometers_per_second ?? NaN,
          ),
          sizeMinM: Number(diamM.estimated_diameter_min ?? NaN),
          sizeMaxM: Number(diamM.estimated_diameter_max ?? NaN),
          isHazardous: Boolean(neo.is_potentially_hazardous_asteroid),
        });
      }
    }

    items.sort((a, b) => a.epochMs - b.epochMs);

    const payload = {
      source: 'NASA NeoWs',
      window: { startDate, endDate },
      fetchedAt: nowIso,
      lastAttemptAt: nowIso,
      usedDemoKey: apiKey === 'DEMO_KEY',
      lastError: null,
      count: items.length,
      hazardousCount: items.filter((i) => i.isHazardous).length,
      items,
    };

    await writeJsonAtomic(ASTEROIDS_PATH, payload);
    console.log(
      `  OK  asteroids (NASA NeoWs): ${items.length} NEOs (${payload.hazardousCount} hazardous) for ${startDate}..${endDate}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ERR asteroids (NASA NeoWs): ${msg}`);
    if (existing) {
      await writeJsonAtomic(ASTEROIDS_PATH, {
        ...existing,
        lastAttemptAt: nowIso,
        lastError: msg,
      });
    } else {
      await writeJsonAtomic(ASTEROIDS_PATH, {
        source: 'NASA NeoWs',
        window: { startDate, endDate },
        fetchedAt: null,
        lastAttemptAt: nowIso,
        lastError: msg,
        count: 0,
        hazardousCount: 0,
        items: [],
      });
    }
  }
}

async function refreshLaunches() {
  const existing = await readJsonSafe(LAUNCHES_PATH);
  const url = 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=15&mode=list';
  const nowIso = new Date().toISOString();

  try {
    const data = await fetchJson(url);
    const results = data?.results;
    if (!Array.isArray(results)) {
      throw new Error('Unexpected Launch Library 2 response format.');
    }

    const items = results.map((l) => ({
      id: String(l.id),
      name: String(l.name ?? 'Unnamed launch').trim(),
      status: String(l.status?.abbrev ?? l.status?.name ?? 'TBD').trim(),
      statusName: String(l.status?.name ?? 'To Be Determined').trim(),
      net: l.net ?? null,
      provider: String(l.lsp_name ?? 'Unknown provider').trim(),
      pad: String(l.pad ?? '').trim(),
      location: String(l.location ?? '').trim(),
      missionType: String(l.mission_type ?? '').trim(),
    }));

    const payload = {
      source: 'Launch Library 2',
      fetchedAt: nowIso,
      lastAttemptAt: nowIso,
      lastError: null,
      count: items.length,
      items,
    };

    await writeJsonAtomic(LAUNCHES_PATH, payload);
    console.log(`  OK  launches (Launch Library 2): ${items.length} upcoming launches`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ERR launches (Launch Library 2): ${msg}`);
    if (existing) {
      await writeJsonAtomic(LAUNCHES_PATH, {
        ...existing,
        lastAttemptAt: nowIso,
        lastError: msg,
      });
    } else {
      await writeJsonAtomic(LAUNCHES_PATH, {
        source: 'Launch Library 2',
        fetchedAt: null,
        lastAttemptAt: nowIso,
        lastError: msg,
        count: 0,
        items: [],
      });
    }
  }
}

async function refreshSpaceWeather() {
  const existing = await readJsonSafe(SPACE_WEATHER_PATH);
  const url = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
  const nowIso = new Date().toISOString();

  try {
    const data = await fetchJson(url);
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Unexpected NOAA SWPC Kp JSON format.');
    }

    const samples = data
      .map((row) => {
        if (Array.isArray(row)) {
          return {
            timeTag: String(row[0] ?? ''),
            kp: Number(row[1]),
            aRunning: Number(row[2]),
            stationCount: Number(row[3]),
          };
        }
        return {
          timeTag: String(row?.time_tag ?? ''),
          kp: Number(row?.Kp),
          aRunning: Number(row?.a_running),
          stationCount: Number(row?.station_count),
        };
      })
      .filter((r) => r.timeTag && r.timeTag !== 'time_tag' && Number.isFinite(r.kp));

    if (samples.length === 0) {
      throw new Error('No valid Kp samples returned by NOAA SWPC.');
    }

    const latest = samples[samples.length - 1];
    const observedAt = latest.timeTag.endsWith('Z')
      ? latest.timeTag
      : `${latest.timeTag}Z`;

    const payload = {
      source: 'NOAA SWPC Planetary K-index',
      endpoint: url,
      terms: 'Public domain US government space-weather data (NOAA/NWS SWPC).',
      units: { kp: 'Kp geomagnetic index (0–9, 3-hour bin)', time: 'UTC' },
      refreshCadenceMinutes: 180,
      fetchedAt: nowIso,
      lastAttemptAt: nowIso,
      observedAt,
      lastError: null,
      latest: {
        kp: latest.kp,
        aRunning: Number.isFinite(latest.aRunning) ? latest.aRunning : null,
        stationCount: Number.isFinite(latest.stationCount) ? latest.stationCount : null,
        observedAt,
        stormLevel:
          latest.kp >= 8
            ? 'G4+ Severe Storm'
            : latest.kp >= 7
              ? 'G3 Strong Storm'
              : latest.kp >= 6
                ? 'G2 Moderate Storm'
                : latest.kp >= 5
                  ? 'G1 Minor Storm'
                  : 'Quiet / Unsettled',
      },
      history: samples.slice(-24),
    };

    await writeJsonAtomic(SPACE_WEATHER_PATH, payload);
    console.log(
      `  OK  space-weather (NOAA SWPC): Kp=${latest.kp} at ${observedAt} (${payload.latest.stormLevel})`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ERR space-weather (NOAA SWPC): ${msg}`);
    if (existing) {
      await writeJsonAtomic(SPACE_WEATHER_PATH, {
        ...existing,
        lastAttemptAt: nowIso,
        lastError: msg,
      });
    } else {
      await writeJsonAtomic(SPACE_WEATHER_PATH, {
        source: 'NOAA SWPC Planetary K-index',
        endpoint: url,
        fetchedAt: null,
        lastAttemptAt: nowIso,
        observedAt: null,
        lastError: msg,
        latest: null,
        history: [],
      });
    }
  }
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const envFile = await loadDotEnv();
  const nasaKey =
    (process.env.NASA_API_KEY || envFile.NASA_API_KEY || 'DEMO_KEY').trim() ||
    'DEMO_KEY';

  console.log('[refresh:feeds] Refreshing NASA NeoWs, Launch Library 2 & NOAA SWPC...');
  if (nasaKey === 'DEMO_KEY') {
    console.log('  INFO NASA_API_KEY not set in .env; using DEMO_KEY (rate-limited).');
  }

  await refreshAsteroids(nasaKey);
  await refreshLaunches();
  await refreshSpaceWeather();
}

main().catch((err) => {
  console.error('[refresh:feeds] Fatal error:', err);
  process.exit(1);
});
