import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import {
  CloudFrontClient,
  CreateInvalidationCommand,
} from '@aws-sdk/client-cloudfront';

const s3 = new S3Client({});
const cloudfront = new CloudFrontClient({});

const BUCKET_NAME = process.env.BUCKET_NAME;
const DISTRIBUTION_ID = process.env.DISTRIBUTION_ID || '';
const NASA_API_KEY = (process.env.NASA_API_KEY || 'DEMO_KEY').trim() || 'DEMO_KEY';

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25000;

const GP_KEY = 'data/gp-cache.json';
const ASTEROIDS_KEY = 'data/asteroids-cache.json';
const LAUNCHES_KEY = 'data/launches-cache.json';

const GP_GROUPS = [
  { key: 'stations', type: 'satellite', label: 'Station' },
  { key: 'cosmos-2251-debris', type: 'debris', label: 'Cosmos 2251 Debris' },
  { key: 'iridium-33-debris', type: 'debris', label: 'Iridium 33 Debris' },
  { key: 'fengyun-1c-debris', type: 'debris', label: 'Fengyun-1C Debris' },
];

async function readS3JsonSafe(key) {
  try {
    const res = await s3.send(
      new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key }),
    );
    const text = await res.Body.transformToString('utf8');
    return JSON.parse(text);
  } catch (err) {
    if (err?.name === 'NoSuchKey' || err?.$metadata?.httpStatusCode === 404) {
      return null;
    }
    console.warn(`[s3] Could not read ${key}: ${err?.message || err}`);
    return null;
  }
}

async function writeS3Json(key, payload) {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: JSON.stringify(payload),
      ContentType: 'application/json; charset=utf-8',
      CacheControl: 'public,max-age=300',
    }),
  );
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OrbitZero-MissionControl/1.0 (AWS Lambda cache refresh)',
        Accept: 'application/json',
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

async function refreshGpCache() {
  const existing = await readS3JsonSafe(GP_KEY);
  if (existing?.fetchedAt) {
    const elapsed = Date.now() - Date.parse(existing.fetchedAt);
    if (Number.isFinite(elapsed) && elapsed < TWO_HOURS_MS - 60_000) {
      const minsLeft = Math.ceil((TWO_HOURS_MS - elapsed) / 60_000);
      console.log(
        `[gp] Skipping CelesTrak refresh — cache fresh (${minsLeft}m remaining).`,
      );
      return { updated: false, reason: 'cooldown', key: GP_KEY };
    }
  }

  const groups = {};
  const counts = {};
  const errors = {};

  for (const group of GP_GROUPS) {
    const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group.key)}&FORMAT=json`;
    try {
      const data = await fetchJson(url);
      if (!Array.isArray(data)) {
        throw new Error('Expected JSON array from CelesTrak');
      }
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
      groups[group.key] = valid;
      counts[group.key] = valid.length;
      console.log(`[gp] OK ${group.key}: ${valid.length} records`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors[group.key] = msg;
      console.error(`[gp] ERR ${group.key}: ${msg}`);
      if (existing?.groups?.[group.key]) {
        groups[group.key] = existing.groups[group.key];
        counts[group.key] = existing.groups[group.key].length;
      }
    }
  }

  const totalFetched = Object.values(counts).reduce((a, b) => a + b, 0);
  if (totalFetched === 0) {
    console.warn('[gp] Zero records fetched; keeping existing S3 cache.');
    return { updated: false, reason: 'upstream-error', errors, key: GP_KEY };
  }

  const payload = {
    source: 'CelesTrak GP JSON',
    fetchedAt: new Date().toISOString(),
    counts,
    total: totalFetched,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
    groups,
  };

  await writeS3Json(GP_KEY, payload);
  return { updated: true, total: totalFetched, counts, key: GP_KEY };
}

async function refreshAsteroids() {
  const existing = await readS3JsonSafe(ASTEROIDS_KEY);
  const start = new Date();
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  const startDate = formatDateIso(start);
  const endDate = formatDateIso(end);
  const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${startDate}&end_date=${endDate}&api_key=${encodeURIComponent(NASA_API_KEY)}`;

  try {
    const data = await fetchJson(url);
    const byDate = data?.near_earth_objects;
    if (!byDate || typeof byDate !== 'object') {
      throw new Error('Unexpected NeoWs response format');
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
      usedDemoKey: NASA_API_KEY === 'DEMO_KEY',
      lastError: null,
      count: items.length,
      hazardousCount: items.filter((i) => i.isHazardous).length,
      items,
    };

    await writeS3Json(ASTEROIDS_KEY, payload);
    console.log(
      `[asteroids] OK: ${items.length} NEOs (${payload.hazardousCount} hazardous)`,
    );
    return { updated: true, count: items.length, key: ASTEROIDS_KEY };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[asteroids] ERR: ${msg}`);
    if (existing) {
      await writeS3Json(ASTEROIDS_KEY, { ...existing, lastError: msg });
      return { updated: false, keptExisting: true, error: msg, key: ASTEROIDS_KEY };
    }
    return { updated: false, error: msg, key: ASTEROIDS_KEY };
  }
}

async function refreshLaunches() {
  const existing = await readS3JsonSafe(LAUNCHES_KEY);
  const url = 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=15&mode=list';

  try {
    const data = await fetchJson(url);
    const results = data?.results;
    if (!Array.isArray(results)) {
      throw new Error('Unexpected Launch Library 2 response format');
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

    await writeS3Json(LAUNCHES_KEY, payload);
    console.log(`[launches] OK: ${items.length} upcoming launches`);
    return { updated: true, count: items.length, key: LAUNCHES_KEY };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[launches] ERR: ${msg}`);
    if (existing) {
      await writeS3Json(LAUNCHES_KEY, { ...existing, lastError: msg });
      return { updated: false, keptExisting: true, error: msg, key: LAUNCHES_KEY };
    }
    return { updated: false, error: msg, key: LAUNCHES_KEY };
  }
}

async function invalidateDataPaths(updatedKeys) {
  if (!DISTRIBUTION_ID || updatedKeys.length === 0) return null;
  const paths = updatedKeys.map((k) => `/${k}`);
  const cmd = new CreateInvalidationCommand({
    DistributionId: DISTRIBUTION_ID,
    InvalidationBatch: {
      CallerReference: `orbit-zero-${Date.now()}`,
      Paths: {
        Quantity: paths.length,
        Items: paths,
      },
    },
  });
  const res = await cloudfront.send(cmd);
  console.log(`[cf] Invalidated ${paths.join(', ')} (${res.Invalidation?.Id})`);
  return res.Invalidation?.Id ?? null;
}

export async function handler() {
  if (!BUCKET_NAME) {
    throw new Error('BUCKET_NAME environment variable is required.');
  }

  const results = [
    await refreshGpCache(),
    await refreshAsteroids(),
    await refreshLaunches(),
  ];

  const updatedKeys = results.filter((r) => r.updated).map((r) => r.key);
  let invalidationId = null;
  if (updatedKeys.length > 0 && DISTRIBUTION_ID) {
    try {
      invalidationId = await invalidateDataPaths(updatedKeys);
    } catch (err) {
      console.error(`[cf] Invalidation failed: ${err?.message || err}`);
    }
  }

  return {
    ok: true,
    timestamp: new Date().toISOString(),
    results,
    invalidationId,
  };
}
