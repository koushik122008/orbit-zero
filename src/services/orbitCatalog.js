import * as satellite from 'satellite.js';

export const EARTH_RADIUS_KM = 6371.0;
export const EARTH_UNIT_RADIUS = 1.0;
export const KM_TO_WORLD = EARTH_UNIT_RADIUS / EARTH_RADIUS_KM;

const GROUP_META = {
  stations: {
    type: 'satellite',
    typeLabel: 'Satellite',
    groupLabel: 'Stations',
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
};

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
 * Loads the locally cached CelesTrak GP JSON snapshot and parses every record
 * with satellite.js json2satrec (never TLE).
 */
export async function loadOrbitCatalog() {
  const response = await fetch('/data/gp-cache.json', {
    cache: 'no-cache',
  });

  if (!response.ok) {
    throw new Error(
      `Failed to load local GP JSON cache (HTTP ${response.status}). Run "npm run refresh:data".`,
    );
  }

  const payload = await response.json();
  if (!payload || !payload.groups || typeof payload.groups !== 'object') {
    throw new Error('Local GP JSON cache has an invalid structure.');
  }

  const objects = [];
  const groupCounts = {};
  let parseErrors = 0;

  for (const [groupKey, records] of Object.entries(payload.groups)) {
    if (!Array.isArray(records)) continue;
    const meta = GROUP_META[groupKey] ?? {
      type: groupKey.includes('debris') ? 'debris' : 'satellite',
      typeLabel: groupKey.includes('debris') ? 'Debris' : 'Satellite',
      groupLabel: groupKey,
    };

    let validInGroup = 0;
    for (const record of records) {
      try {
        const satrec = satellite.json2satrec(record);
        if (!satrec) {
          parseErrors += 1;
          continue;
        }
        objects.push({
          id: String(record.NORAD_CAT_ID),
          noradId: record.NORAD_CAT_ID,
          name: String(record.OBJECT_NAME).trim(),
          type: meta.type,
          typeLabel: meta.typeLabel,
          group: groupKey,
          groupLabel: meta.groupLabel,
          satrec,
        });
        validInGroup += 1;
      } catch {
        parseErrors += 1;
      }
    }
    groupCounts[groupKey] = validInGroup;
  }

  const satelliteTotal = objects.filter((o) => o.type === 'satellite').length;
  const debrisTotal = objects.length - satelliteTotal;

  return {
    source: payload.source ?? 'CelesTrak GP JSON',
    fetchedAt: payload.fetchedAt ?? null,
    parseErrors,
    groupCounts,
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
    const pv = satellite.propagate(obj.satrec, date);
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
 * Computes live geodetic telemetry (altitude, latitude, longitude) for a single object.
 */
export function computeObjectSnapshot(obj, date) {
  const gmst = satellite.gstime(date);
  const pv = satellite.propagate(obj.satrec, date);
  const pos = pv?.position;

  if (!pos || typeof pos === 'boolean') {
    return null;
  }

  const geo = satellite.eciToGeodetic(pos, gmst);
  const altitudeKm = geo.height;
  const latDeg = satellite.degreesLat(geo.latitude);
  const lonDeg = satellite.degreesLong(geo.longitude);

  let speedKmS = null;
  const vel = pv?.velocity;
  if (vel && typeof vel !== 'boolean') {
    speedKmS = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
  }

  return {
    id: obj.id,
    noradId: obj.noradId,
    name: obj.name,
    type: obj.type,
    typeLabel: obj.typeLabel,
    group: obj.group,
    groupLabel: obj.groupLabel,
    altitudeKm,
    latDeg,
    lonDeg,
    speedKmS,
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
