import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'public', 'data');
const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
const SNAPSHOTS_INDEX_PATH = path.join(SNAPSHOTS_DIR, 'index.json');
const OUTPUT_PATH = path.join(DATA_DIR, 'gp-cache.json');
const LOCK_PATH = path.join(DATA_DIR, '.gp-refresh.lock');

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25000;
const LOCK_STALE_MS = 10 * 60 * 1000;
const MAX_SNAPSHOTS = 30;

export const GROUP_REGISTRY = [
  { key: 'stations', type: 'satellite', label: 'Stations', defaultEnabled: true },
  { key: 'cosmos-2251-debris', type: 'debris', label: 'Cosmos 2251 Debris', defaultEnabled: true },
  { key: 'iridium-33-debris', type: 'debris', label: 'Iridium 33 Debris', defaultEnabled: true },
  { key: 'fengyun-1c-debris', type: 'debris', label: 'Fengyun-1C Debris', defaultEnabled: true },
  { key: 'weather', type: 'satellite', label: 'Weather Satellites', defaultEnabled: false },
  { key: 'gps-ops', type: 'satellite', label: 'GPS Operational', defaultEnabled: false },
  { key: 'galileo', type: 'satellite', label: 'Galileo GNSS', defaultEnabled: false },
  { key: 'resource', type: 'satellite', label: 'Earth Resources', defaultEnabled: false },
];

const GROUP_MAP = Object.fromEntries(GROUP_REGISTRY.map((g) => [g.key, g]));

async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(data), 'utf8');
  await fs.rename(tmpPath, filePath);
}

async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function acquireLock() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const stat = await fs.stat(LOCK_PATH);
    if (Date.now() - stat.mtimeMs < LOCK_STALE_MS) {
      throw new Error('Another CelesTrak refresh job is already running (lockfile active).');
    }
    await fs.unlink(LOCK_PATH).catch(() => {});
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const fh = await fs.open(LOCK_PATH, 'wx');
  await fh.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  await fh.close();
}

async function releaseLock() {
  await fs.unlink(LOCK_PATH).catch(() => {});
}

function parseRequestedGroups() {
  const arg = process.argv.find((a) => a.startsWith('--groups='));
  if (!arg) {
    return GROUP_REGISTRY.filter((g) => g.defaultEnabled);
  }
  const keys = arg
    .slice('--groups='.length)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = keys.map((k) => GROUP_MAP[k]).filter(Boolean);
  return selected.length > 0 ? selected : GROUP_REGISTRY.filter((g) => g.defaultEnabled);
}

function isValidGpRecord(r) {
  return Boolean(
    r &&
      typeof r === 'object' &&
      r.OBJECT_NAME &&
      r.NORAD_CAT_ID != null &&
      r.EPOCH &&
      Number.isFinite(r.MEAN_MOTION) &&
      Number.isFinite(r.ECCENTRICITY) &&
      Number.isFinite(r.INCLINATION),
  );
}

async function fetchWithTimeout(url, attempt = 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'OrbitZero-MissionControl/2.0 (cached GP JSON refresh)',
        Accept: 'application/json',
      },
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      return fetchWithTimeout(url, attempt + 1);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function updateSnapshotArchive(payload) {
  await fs.mkdir(SNAPSHOTS_DIR, { recursive: true });
  const stamp = payload.fetchedAt.replace(/[:.]/g, '-');
  const fileName = `gp-${stamp}.json`;
  const snapPath = path.join(SNAPSHOTS_DIR, fileName);
  await writeJsonAtomic(snapPath, payload);

  const existingIndex = (await readJsonSafe(SNAPSHOTS_INDEX_PATH)) ?? {
    version: 2,
    retentionLimit: MAX_SNAPSHOTS,
    snapshots: [],
  };

  const entry = {
    id: stamp,
    file: `/data/snapshots/${fileName}`,
    capturedAt: payload.fetchedAt,
    source: payload.source,
    totalRecords: payload.counts.total,
    satellites: payload.counts.satellites,
    debris: payload.counts.debris,
    groups: Object.keys(payload.groups),
    hasPartialError: Object.values(payload.groupMeta ?? {}).some((m) => Boolean(m.lastError)),
  };

  const deduped = [
    entry,
    ...(existingIndex.snapshots ?? []).filter((s) => s.capturedAt !== entry.capturedAt),
  ];

  // Retention pruning
  while (deduped.length > MAX_SNAPSHOTS) {
    const removed = deduped.pop();
    if (removed?.file) {
      const oldName = path.basename(removed.file);
      await fs.unlink(path.join(SNAPSHOTS_DIR, oldName)).catch(() => {});
    }
  }

  await writeJsonAtomic(SNAPSHOTS_INDEX_PATH, {
    version: 2,
    retentionLimit: MAX_SNAPSHOTS,
    updatedAt: new Date().toISOString(),
    snapshots: deduped,
  });
}

async function main() {
  const requestedGroups = parseRequestedGroups();
  const forceCheck = process.argv.includes('--status');

  const existing = (await readJsonSafe(OUTPUT_PATH)) ?? null;

  if (forceCheck) {
    const nowMs = Date.now();
    const meta = existing?.groupMeta ?? {};
    const status = requestedGroups.map((g) => {
      const last = meta[g.key]?.lastSuccessAt ?? existing?.fetchedAt ?? null;
      const lastMs = last ? Date.parse(last) : 0;
      const nextMs = lastMs ? lastMs + TWO_HOURS_MS : nowMs;
      return {
        group: g.key,
        type: g.type,
        lastSuccessAt: last,
        lastError: meta[g.key]?.lastError ?? null,
        recordCount: meta[g.key]?.recordCount ?? existing?.counts?.[g.key] ?? 0,
        nextPermittedRefreshAt: new Date(Math.max(nowMs, nextMs)).toISOString(),
      };
    });
    console.log(JSON.stringify({ ok: true, status }, null, 2));
    return;
  }

  await acquireLock();
  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextGroups = { ...(existing?.groups ?? {}) };
    const nextGroupMeta = { ...(existing?.groupMeta ?? {}) };
    let anyUpdated = false;
    let totalExcluded = 0;

    for (const group of requestedGroups) {
      const prevMeta = nextGroupMeta[group.key] ?? {
        type: group.type,
        label: group.label,
        lastSuccessAt: existing?.groups?.[group.key] ? existing?.fetchedAt ?? null : null,
        lastAttemptAt: null,
        lastError: null,
        recordCount: existing?.groups?.[group.key]?.length ?? 0,
        excludedCount: 0,
        nextPermittedRefreshAt: null,
      };

      const lastSuccessMs = prevMeta.lastSuccessAt ? Date.parse(prevMeta.lastSuccessAt) : 0;
      if (Number.isFinite(lastSuccessMs) && lastSuccessMs > 0 && nowMs - lastSuccessMs < TWO_HOURS_MS) {
        const nextAllowed = new Date(lastSuccessMs + TWO_HOURS_MS).toISOString();
        console.log(
          `[refresh:data] SKIP ${group.key}: within 2h cooldown (next allowed ${nextAllowed}).`,
        );
        nextGroupMeta[group.key] = {
          ...prevMeta,
          type: group.type,
          label: group.label,
          nextPermittedRefreshAt: nextAllowed,
        };
        continue;
      }

      const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group.key)}&FORMAT=json`;
      try {
        const raw = await fetchWithTimeout(url);
        if (!Array.isArray(raw)) {
          throw new Error('Expected JSON array from CelesTrak.');
        }
        const valid = raw.filter(isValidGpRecord);
        const excluded = raw.length - valid.length;
        totalExcluded += excluded;

        nextGroups[group.key] = valid;
        nextGroupMeta[group.key] = {
          type: group.type,
          label: group.label,
          lastSuccessAt: nowIso,
          lastAttemptAt: nowIso,
          lastError: null,
          recordCount: valid.length,
          excludedCount: excluded,
          nextPermittedRefreshAt: new Date(nowMs + TWO_HOURS_MS).toISOString(),
        };
        anyUpdated = true;
        console.log(`  OK  ${group.key} (${group.type}): ${valid.length} valid, ${excluded} excluded`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`  ERR ${group.key}: ${msg} — retaining previous data & timestamp`);
        nextGroupMeta[group.key] = {
          ...prevMeta,
          type: group.type,
          label: group.label,
          lastAttemptAt: nowIso,
          lastError: msg,
          nextPermittedRefreshAt: prevMeta.lastSuccessAt
            ? new Date(Date.parse(prevMeta.lastSuccessAt) + TWO_HOURS_MS).toISOString()
            : nowIso,
        };
      }
    }

    // Recompute deduplicated counts accurately
    const seenIds = new Map();
    const counts = {};
    for (const [gKey, records] of Object.entries(nextGroups)) {
      if (!Array.isArray(records)) continue;
      counts[gKey] = records.length;
      const gType = GROUP_MAP[gKey]?.type ?? (gKey.includes('debris') ? 'debris' : 'satellite');
      for (const r of records) {
        const id = String(r.NORAD_CAT_ID);
        if (!seenIds.has(id) || gType === 'satellite') {
          seenIds.set(id, gType);
        }
      }
    }

    let satCount = 0;
    let debCount = 0;
    for (const t of seenIds.values()) {
      if (t === 'satellite') satCount += 1;
      else debCount += 1;
    }
    counts.satellites = satCount;
    counts.debris = debCount;
    counts.total = seenIds.size;

    const payload = {
      schemaVersion: 2,
      source: 'CelesTrak GP JSON',
      format: 'JSON',
      fetchedAt: anyUpdated ? nowIso : existing?.fetchedAt ?? null,
      lastAttemptAt: nowIso,
      minRefreshIntervalHours: 2,
      excludedCount: totalExcluded,
      counts,
      groupMeta: nextGroupMeta,
      groups: nextGroups,
    };

    await writeJsonAtomic(OUTPUT_PATH, payload);
    if (anyUpdated) {
      await updateSnapshotArchive(payload);
    }
    console.log(
      `[refresh:data] Done. unique=${counts.total} (sat=${satCount}, deb=${debCount}), updated=${anyUpdated}`,
    );
  } finally {
    await releaseLock();
  }
}

main().catch((err) => {
  console.error('[refresh:data] Fatal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
