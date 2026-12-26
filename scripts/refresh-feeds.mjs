import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(PROJECT_ROOT, '.env');
const DATA_DIR = path.join(PROJECT_ROOT, 'public', 'data');
const ASTEROIDS_PATH = path.join(DATA_DIR, 'asteroids-cache.json');
const LAUNCHES_PATH = path.join(DATA_DIR, 'launches-cache.json');

const TIMEOUT_MS = 25000;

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
    // .env is optional; script falls back cleanly to DEMO_KEY for NeoWs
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

async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OrbitZero-MissionControl/0.5 (local feed cache refresh)',
        Accept: 'application/json',
        ...headers,
      },
    });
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
      fetchedAt: new Date().toISOString(),
      usedDemoKey: apiKey === 'DEMO_KEY',
      lastError: null,
      count: items.length,
      hazardousCount: items.filter((i) => i.isHazardous).length,
      items,
    };

    await fs.writeFile(ASTEROIDS_PATH, JSON.stringify(payload, null, 2), 'utf8');
    console.log(
      `  OK  asteroids (NASA NeoWs): ${items.length} NEOs (${payload.hazardousCount} hazardous) for ${startDate}..${endDate}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ERR asteroids (NASA NeoWs): ${msg}`);
    if (existing) {
      console.warn(
        `  KEEP asteroids: preserving cached snapshot from ${existing.fetchedAt}`,
      );
      await fs.writeFile(
        ASTEROIDS_PATH,
        JSON.stringify({ ...existing, lastError: msg }, null, 2),
        'utf8',
      );
    } else {
      await fs.writeFile(
        ASTEROIDS_PATH,
        JSON.stringify(
          {
            source: 'NASA NeoWs',
            window: { startDate, endDate },
            fetchedAt: null,
            lastError: msg,
            count: 0,
            hazardousCount: 0,
            items: [],
          },
          null,
          2,
        ),
        'utf8',
      );
    }
  }
}

async function refreshLaunches() {
  const existing = await readJsonSafe(LAUNCHES_PATH);
  const url = 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=15&mode=list';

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
      fetchedAt: new Date().toISOString(),
      lastError: null,
      count: items.length,
      items,
    };

    await fs.writeFile(LAUNCHES_PATH, JSON.stringify(payload, null, 2), 'utf8');
    console.log(`  OK  launches (Launch Library 2): ${items.length} upcoming launches`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`  ERR launches (Launch Library 2): ${msg}`);
    if (existing) {
      console.warn(
        `  KEEP launches: preserving cached snapshot from ${existing.fetchedAt}`,
      );
      await fs.writeFile(
        LAUNCHES_PATH,
        JSON.stringify({ ...existing, lastError: msg }, null, 2),
        'utf8',
      );
    } else {
      await fs.writeFile(
        LAUNCHES_PATH,
        JSON.stringify(
          {
            source: 'Launch Library 2',
            fetchedAt: null,
            lastError: msg,
            count: 0,
            items: [],
          },
          null,
          2,
        ),
        'utf8',
      );
    }
  }
}

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const envFile = await loadDotEnv();
  const nasaKey =
    (process.env.NASA_API_KEY || envFile.NASA_API_KEY || 'DEMO_KEY').trim() ||
    'DEMO_KEY';

  console.log('[refresh:feeds] Refreshing NASA NeoWs & Launch Library 2 caches...');
  if (nasaKey === 'DEMO_KEY') {
    console.log('  INFO NASA_API_KEY not set in .env; using DEMO_KEY (rate-limited).');
  }

  await refreshAsteroids(nasaKey);
  await refreshLaunches();
}

main().catch((err) => {
  console.error('[refresh:feeds] Fatal error:', err);
  process.exit(1);
});
