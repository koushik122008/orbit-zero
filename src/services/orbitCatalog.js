import * as satellite from 'satellite.js';

export const EARTH_RADIUS_KM = 6371.0;
export const EARTH_UNIT_RADIUS = 1.0;
export const KM_TO_WORLD = EARTH_UNIT_RADIUS / EARTH_RADIUS_KM;
export const MIN_CELESTRAK_REFRESH_MS = 2 * 60 * 60 * 1000;

/**
 * Explicit catalog group registry shared by the UI, catalog loader, and screening worker.
 * Never assume "anything other than stations is debris".
 */
export const GROUP_META = {
  stations: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Stations',
  },
  active: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Active Satellites',
  },
  weather: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Weather Satellites',
  },
  'gps-ops': {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'GPS Operational',
  },
  galileo: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Galileo GNSS',
  },
  resource: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Earth Resources',
  },
  starlink: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Starlink',
  },
  'cosmos-2251-debris': {
    type: 'debris',
    typeLabel: 'Debris',
    groupLabel: 'Cosmos 2251 Debris',
  },
  'iridium-33-debris': {
    type: 'debris',
    typeLabel: 'Debris',
    groupLabel: 'Iridium 33 Debris',
  },
  'fengyun-1c-debris': {
    type: 'debris',
    typeLabel: 'Debris',
    groupLabel: 'Fengyun-1C Debris',
  },
  '1999-025': {
    type: 'debris',
    typeLabel: 'Debris',
    groupLabel: 'Fengyun-1C Debris',
  },
};

export function getGroupMeta(groupKey) {
  if (GROUP_META[groupKey]) return GROUP_META[groupKey];
  const lower = String(groupKey || '').toLowerCase();
  const isDebris =
    lower.includes('debris') ||
    lower.includes('deb') ||
    lower.includes('r/b') ||
    lower.includes('1999-025');
  return {
    type: isDebris ? 'debris' : 'satellite',
    typeLabel: isDebris ? 'Debris' : 'Satellite',
    groupLabel: groupKey,
  };
}

/**
 * Parses a CelesTrak GP record EPOCH string safely as UTC epoch ms.
 */
export function parseEpochMs(epochStr) {
  if (!epochStr) return null;
  const s = String(epochStr).trim();
  const iso = /[zZ]|[+-]\d{2}:\d{2}$/.test(s) ? s : `${s}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatDataAge(epochMs, referenceMs = Date.now()) {
  if (!Number.isFinite(epochMs)) return 'Unknown';
  const diffMin = Math.max(0, Math.round((referenceMs - epochMs) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 48) return `${hrs}h ${diffMin % 60}m`;
  return `${(hrs / 24).toFixed(1)}d`;
}

/**
 * Converts ECI coordinates (km) into Three.js right-handed world units
 * matching SphereGeometry UV longitude (X = +x_eci, Y = +z_eci, Z = -y_eci).
 */
export function eciToThree(eciKm, target) {
  const x = eciKm.x * KM_TO_WORLD;
  const y = eciKm.z * KM_TO_WORLD;
  const z = -eciKm.y * KM_TO_WORLD;
  if (target) {
    target.set(x, y, z);
    return target;
  }
  return { x, y, z };
}

/**
 * Parses a raw GP JSON cache payload into a deduplicated catalog keyed by NORAD_CAT_ID.
 * Preserves multi-group membership (`groups[]`, `groupLabels[]`), explicit object types,
 * per-object element epochs, and excluded/invalid record counts.
 */
export function parseGpPayload(payload, options = {}) {
  if (!payload || !payload.groups || typeof payload.groups !== 'object') {
    throw new Error('GP JSON cache has an invalid structure.');
  }

  const byId = new Map();
  const groupCounts = {};
  const excludedRecords = [];
  let duplicateMerges = 0;

  for (const [groupKey, records] of Object.entries(payload.groups)) {
    if (!Array.isArray(records)) continue;
    const meta = getGroupMeta(groupKey);
    let validInGroup = 0;

    for (const record of records) {
      if (
        !record ||
        typeof record !== 'object' ||
        record.NORAD_CAT_ID == null ||
        !record.OBJECT_NAME
      ) {
        excludedRecords.push({
          group: groupKey,
          reason: 'Missing NORAD_CAT_ID or OBJECT_NAME',
          name: record?.OBJECT_NAME ?? 'Unknown',
        });
        continue;
      }

      let satrec = null;
      try {
        satrec = satellite.json2satrec(record);
      } catch (err) {
        excludedRecords.push({
          group: groupKey,
          id: String(record.NORAD_CAT_ID),
          name: String(record.OBJECT_NAME),
          reason: err instanceof Error ? err.message : 'json2satrec failed',
        });
        continue;
      }

      if (!satrec || !Number.isFinite(satrec.no) || satrec.no <= 0) {
        excludedRecords.push({
          group: groupKey,
          id: String(record.NORAD_CAT_ID),
          name: String(record.OBJECT_NAME),
          reason: 'Invalid mean motion',
        });
        continue;
      }

      const id = String(record.NORAD_CAT_ID);
      const name = String(record.OBJECT_NAME).trim();
      // If object name explicitly says DEB, honor explicit debris unless group is stations
      const explicitType =
        meta.type === 'debris'
          ? 'debris'
          : /\bDEB\b/i.test(name) && groupKey !== 'stations'
            ? 'debris'
            : meta.type;

      validInGroup += 1;
      const existing = byId.get(id);
      if (existing) {
        duplicateMerges += 1;
        if (!existing.groups.includes(groupKey)) {
          existing.groups.push(groupKey);
          existing.groupLabels.push(meta.groupLabel);
        }
        // Prefer satellite classification if a NORAD ID belongs to both an active group and another group
        if (existing.type !== 'satellite' && explicitType === 'satellite') {
          existing.type = 'satellite';
          existing.typeLabel = 'Satellite';
        }
        continue;
      }

      const epochMs = parseEpochMs(record.EPOCH);
      const incDeg = Number.isFinite(record.INCLINATION) ? record.INCLINATION : null;
      const ecc = Number.isFinite(record.ECCENTRICITY) ? record.ECCENTRICITY : null;
      const periodMin = Number.isFinite(satrec.no) && satrec.no > 0 ? (2 * Math.PI) / satrec.no : null;

      byId.set(id, {
        id,
        noradId: record.NORAD_CAT_ID,
        name,
        objectId: record.OBJECT_ID ?? null,
        type: explicitType,
        typeLabel: explicitType === 'satellite' ? 'Satellite' : 'Debris',
        group: groupKey,
        groupLabel: meta.groupLabel,
        groups: [groupKey],
        groupLabels: [meta.groupLabel],
        epochIso: record.EPOCH ?? null,
        epochMs,
        inclinationDeg: incDeg,
        eccentricity: ecc,
        bstar: Number.isFinite(record.BSTAR) ? record.BSTAR : null,
        periodMin,
        satrec,
        rawRecord: record,
      });
    }
    groupCounts[groupKey] = validInGroup;
  }

  const objects = Array.from(byId.values());
  const satelliteTotal = objects.filter((o) => o.type === 'satellite').length;
  const debrisTotal = objects.length - satelliteTotal;

  const groupMeta = {};
  for (const gKey of Object.keys(groupCounts)) {
    const srcMeta = payload.groupMeta?.[gKey] ?? {};
    const info = getGroupMeta(gKey);
    groupMeta[gKey] = {
      type: srcMeta.type ?? info.type,
      label: srcMeta.label ?? info.groupLabel,
      lastSuccessAt: srcMeta.lastSuccessAt ?? payload.fetchedAt ?? null,
      lastAttemptAt: srcMeta.lastAttemptAt ?? payload.fetchedAt ?? null,
      lastError: srcMeta.lastError ?? null,
      recordCount: srcMeta.recordCount ?? groupCounts[gKey],
      excludedCount: srcMeta.excludedCount ?? 0,
      nextPermittedRefreshAt:
        srcMeta.nextPermittedRefreshAt ??
        (payload.fetchedAt
          ? new Date(Date.parse(payload.fetchedAt) + MIN_CELESTRAK_REFRESH_MS).toISOString()
          : null),
    };
  }

  return {
    source: payload.source ?? 'CelesTrak GP JSON',
    schemaVersion: payload.schemaVersion ?? 1,
    fetchedAt: payload.fetchedAt ?? null,
    lastAttemptAt: payload.lastAttemptAt ?? payload.fetchedAt ?? null,
    isSnapshot: Boolean(options.isSnapshot),
    snapshotId: options.snapshotId ?? null,
    isOfflineFallback: Boolean(options.isOfflineFallback),
    parseErrors: excludedRecords.length,
    excludedRecords,
    duplicateMerges,
    groupCounts,
    groupMeta,
    rawGroups: payload.groups,
    counts: {
      satellites: satelliteTotal,
      debris: debrisTotal,
      total: objects.length,
    },
    objects,
  };
}

/**
 * Loads the locally cached CelesTrak GP JSON snapshot (or a specified archived snapshot URL).
 */
export async function loadOrbitCatalog(url = '/data/gp-cache.json', options = {}) {
  const response = await fetch(url, {
    cache: 'no-cache',
  });

  if (!response.ok) {
    throw new Error(
      `Failed to load GP JSON cache from ${url} (HTTP ${response.status}). Run "npm run refresh:data".`,
    );
  }

  const payload = await response.json();
  return parseGpPayload(payload, options);
}

export async function loadSnapshotIndex() {
  try {
    const res = await fetch('/data/snapshots/index.json', { cache: 'no-cache' });
    if (!res.ok) return { retentionLimit: 30, snapshots: [] };
    return await res.json();
  } catch {
    return { retentionLimit: 30, snapshots: [] };
  }
}

/**
 * Propagates all catalog objects to `date` using satellite.js and writes scaled
 * Three.js positions directly into GPU-ready typed arrays.
 */
export function propagateCatalog(catalog, date, positions, alphas) {
  const gmst = satellite.gstime(date);
  const objects = catalog.objects;
  let propagatedSatellites = 0;
  let propagatedDebris = 0;
  let failed = 0;

  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i];
    let pv = null;
    try {
      pv = satellite.propagate(obj.satrec, date);
    } catch {
      pv = null;
    }
    const pos = pv?.position;

    if (
      !pos ||
      typeof pos === 'boolean' ||
      !Number.isFinite(pos.x) ||
      !Number.isFinite(pos.y) ||
      !Number.isFinite(pos.z)
    ) {
      positions[i * 3] = 0;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = 0;
      alphas[i] = 0;
      failed += 1;
      continue;
    }

    positions[i * 3] = pos.x * KM_TO_WORLD;
    positions[i * 3 + 1] = pos.z * KM_TO_WORLD;
    positions[i * 3 + 2] = -pos.y * KM_TO_WORLD;
    alphas[i] = obj.type === 'satellite' ? 1.0 : 0.72;

    if (obj.type === 'satellite') {
      propagatedSatellites += 1;
    } else {
      propagatedDebris += 1;
    }
  }

  return {
    gmst,
    propagatedSatellites,
    propagatedDebris,
    failed,
  };
}

/**
 * Computes geodetic telemetry (altitude, latitude, longitude, speed, epoch age) at `date`.
 */
export function computeObjectSnapshot(obj, date) {
  const gmst = satellite.gstime(date);
  let pv = null;
  try {
    pv = satellite.propagate(obj.satrec, date);
  } catch {
    return null;
  }
  const pos = pv?.position;

  if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) {
    return null;
  }

  const geo = satellite.eciToGeodetic(pos, gmst);
  const altitudeKm = geo.height;
  const latDeg = satellite.degreesLat(geo.latitude);
  const lonDeg = satellite.degreesLong(geo.longitude);

  let speedKmS = null;
  const vel = pv?.velocity;
  if (vel && typeof vel !== 'boolean' && Number.isFinite(vel.x)) {
    speedKmS = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
  }

  return {
    id: obj.id,
    noradId: obj.noradId,
    name: obj.name,
    objectId: obj.objectId ?? null,
    type: obj.type,
    typeLabel: obj.typeLabel,
    group: obj.group,
    groupLabel: obj.groupLabel,
    groups: obj.groups ?? [obj.group],
    groupLabels: obj.groupLabels ?? [obj.groupLabel],
    epochIso: obj.epochIso ?? null,
    epochMs: obj.epochMs ?? null,
    dataAge: formatDataAge(obj.epochMs, date.getTime()),
    altitudeKm,
    latDeg,
    lonDeg,
    speedKmS,
    periodMin: obj.periodMin ?? null,
    inclinationDeg: obj.inclinationDeg ?? null,
    source: 'CelesTrak GP JSON (SGP4)',
    sampledAtUtc: date.toISOString(),
  };
}

export function formatUpdatedTimestamp(isoString) {
  if (!isoString) return 'Unknown';
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return 'Unknown';
  const date = new Date(ms);
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
