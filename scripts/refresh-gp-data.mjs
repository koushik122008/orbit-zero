import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(PROJECT_ROOT, 'public', 'data', 'gp-cache.json');

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25000;

const GROUPS = [
  { key: 'stations', type: 'satellite', label: 'Station' },
  { key: 'cosmos-2251-debris', type: 'debris', label: 'Cosmos 2251 Debris' },
  { key: 'iridium-33-debris', type: 'debris', label: 'Iridium 33 Debris' },
  { key: 'fengyun-1c-debris', type: 'debris', label: 'Fengyun-1C Debris' },
];

async function readExistingCache() {
  try {
    const raw = await fs.readFile(OUTPUT_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

async function fetchGroupJson(groupKey) {
  const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(groupKey)}&FORMAT=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OrbitZero-MissionControl/0.2 (local cached GP JSON refresh)',
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    const data = await res.json();
    if (!Array.isArray(data)) {
      throw new Error('Unexpected response format (expected JSON array)');
    }

    // Keep only records containing required GP fields for satellite.js json2satrec
    const valid = data.filter(
      (r) =>
        r &&
        typeof r === 'object' &&
        r.OBJECT_NAME &&
        r.NORAD_CAT_ID != null &&
        r.EPOCH &&
        typeof r.MEAN_MOTION === 'number' &&
        typeof r.ECCENTRICITY === 'number' &&
        typeof r.INCLINATION === 'number',
    );

    return { records: valid, rawCount: data.length };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const existing = await readExistingCache();
  if (existing?.fetchedAt) {
    const lastFetchedMs = Date.parse(existing.fetchedAt);
    if (Number.isFinite(lastFetchedMs)) {
      const elapsed = Date.now() - lastFetchedMs;
      if (elapsed < TWO_HOURS_MS) {
        const remaining = TWO_HOURS_MS - elapsed;
        console.log(
          `[refresh:data] Cache is still fresh (last fetched ${existing.fetchedAt}).`,
        );
        console.log(
          `[refresh:data] CelesTrak GP JSON refetch is limited to once every 2 hours. Try again in ${formatDuration(remaining)}.`,
        );
        process.exit(0);
      }
    }
  }

  console.log('[refresh:data] Fetching CelesTrak GP JSON groups...');
  const groups = {};
  const counts = {};
  const errors = {};

  for (const group of GROUPS) {
    try {
      const { records, rawCount } = await fetchGroupJson(group.key);
      groups[group.key] = records;
      counts[group.key] = records.length;
      console.log(
        `  OK  ${group.key}: ${records.length} valid records (raw: ${rawCount})`,
      );
    } catch (err) {
      errors[group.key] = err instanceof Error ? err.message : String(err);
      console.error(`  ERR ${group.key}: ${errors[group.key]}`);
    }
  }

  const fetchedCount = Object.keys(groups).length;
  if (fetchedCount === 0) {
    console.error(
      '[refresh:data] All CelesTrak requests failed. Existing cache was left untouched.',
    );
    process.exit(1);
  }

  // If any group failed partially, preserve its prior cached copy if available
  for (const group of GROUPS) {
    if (!groups[group.key] && existing?.groups?.[group.key]) {
      groups[group.key] = existing.groups[group.key];
      counts[group.key] = existing.groups[group.key].length;
      console.warn(
        `  KEEP ${group.key}: preserved ${counts[group.key]} cached records from prior snapshot.`,
      );
    }
  }

  const satelliteCount = counts.stations ?? 0;
  const debrisCount = GROUPS.filter((g) => g.type === 'debris').reduce(
    (sum, g) => sum + (counts[g.key] ?? 0),
    0,
  );

  const payload = {
    source: 'CelesTrak GP JSON',
    format: 'GP_JSON',
    fetchedAt: new Date().toISOString(),
    minRefreshIntervalHours: 2,
    partialErrors: Object.keys(errors).length > 0 ? errors : undefined,
    counts: {
      ...counts,
      satellites: satelliteCount,
      debris: debrisCount,
      total: satelliteCount + debrisCount,
    },
    groups,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload), 'utf8');

  console.log(
    `[refresh:data] Saved ${payload.counts.total} objects (${satelliteCount} satellites, ${debrisCount} debris) to public/data/gp-cache.json`,
  );
}

main().catch((err) => {
  console.error('[refresh:data] Fatal error:', err);
  process.exit(1);
});
