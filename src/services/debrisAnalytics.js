import * as satellite from 'satellite.js';
import { EARTH_RADIUS_KM } from './launchSimulation.js';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Simple astronomical approximation of Sun ECI unit vector for day/night terminator
 * and cylindrical Earth shadow checks (educational accuracy ~1°).
 */
export function getSunDirectionEci(dateMs) {
  const jd = dateMs / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const meanLon = ((280.460 + 0.9856474 * n) % 360 + 360) % 360;
  const meanAnom = (((357.528 + 0.9856003 * n) % 360 + 360) % 360) * DEG2RAD;
  const eclLon = (meanLon + 1.915 * Math.sin(meanAnom) + 0.020 * Math.sin(2 * meanAnom)) * DEG2RAD;
  const obliq = (23.439 - 0.0000004 * n) * DEG2RAD;
  return {
    x: Math.cos(eclLon),
    y: Math.cos(obliq) * Math.sin(eclLon),
    z: Math.sin(obliq) * Math.sin(eclLon),
  };
}

/**
 * Returns true if an ECI position (km) lies inside Earth's cylindrical umbra shadow.
 */
export function isObjectInEarthShadow(posEciKm, sunDir) {
  if (!posEciKm || !sunDir) return false;
  const dot = posEciKm.x * sunDir.x + posEciKm.y * sunDir.y + posEciKm.z * sunDir.z;
  if (dot >= 0) return false; // on sunward hemisphere
  const px = posEciKm.x - dot * sunDir.x;
  const py = posEciKm.y - dot * sunDir.y;
  const pz = posEciKm.z - dot * sunDir.z;
  return Math.hypot(px, py, pz) < EARTH_RADIUS_KM;
}

/**
 * Computes exact spherical-Earth geometric footprint central half-angle (degrees)
 * and surface radius (km) for a given altitude & minimum elevation angle.
 */
export function computeCommsFootprint(altitudeKm, minElevationDeg = 10) {
  const h = Math.max(0, Number(altitudeKm) || 0);
  const el = Math.max(0, Math.min(89, Number(minElevationDeg) || 0)) * DEG2RAD;
  const ratio = (EARTH_RADIUS_KM / (EARTH_RADIUS_KM + h)) * Math.cos(el);
  const lambdaRad = Math.max(0, Math.acos(Math.min(1, ratio)) - el);
  return {
    halfAngleDeg: lambdaRad * RAD2DEG,
    radiusKm: lambdaRad * EARTH_RADIUS_KM,
    disclaimer: 'Geometric line-of-sight footprint only — does not model radio power, terrain, or licensing.',
  };
}

/**
 * Builds altitude shell density bins with explicit spherical shell volume normalization
 * and exact count reconciliation against valid filtered catalog records.
 */
export function buildAltitudeShellBins({
  catalog,
  dateMs = Date.now(),
  groupFilter = 'all',
  typeFilter = 'all',
  binSizeKm = 100,
  minAltKm = 200,
  maxAltKm = 2000,
}) {
  if (!catalog?.objects) {
    return {
      bins: [],
      validCount: 0,
      excludedCount: 0,
      outOfRangeCount: 0,
      maxCount: 0,
      maxDensity: 0,
      normalizationNote: 'Spherical shell volume V = 4/3 π (r_outer³ − r_inner³). Density = objects per 10⁶ km³.',
    };
  }

  const numBins = Math.ceil((maxAltKm - minAltKm) / binSizeKm);
  const bins = Array.from({ length: numBins }, (_, idx) => {
    const altLow = minAltKm + idx * binSizeKm;
    const altHigh = altLow + binSizeKm;
    const rIn = EARTH_RADIUS_KM + altLow;
    const rOut = EARTH_RADIUS_KM + altHigh;
    const volumeKm3 = (4 / 3) * Math.PI * (rOut ** 3 - rIn ** 3);
    return {
      index: idx,
      altLow,
      altHigh,
      label: `${altLow}–${altHigh} km`,
      count: 0,
      satellites: 0,
      debris: 0,
      volumeKm3,
      densityPer1e6Km3: 0,
      latBands: { low: 0, mid: 0, polar: 0 }, // |lat| < 30, 30-60, >= 60
    };
  });

  const date = new Date(dateMs);
  const gmst = satellite.gstime(date);
  let validCount = 0;
  let excludedCount = 0;
  let outOfRangeCount = 0;

  for (const obj of catalog.objects) {
    if (typeFilter !== 'all' && obj.type !== typeFilter) continue;
    if (
      groupFilter !== 'all' &&
      !(obj.groups ? obj.groups.includes(groupFilter) : obj.group === groupFilter)
    ) {
      continue;
    }

    let pv = null;
    try {
      pv = satellite.propagate(obj.satrec, date);
    } catch {
      excludedCount += 1;
      continue;
    }
    const pos = pv?.position;
    if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) {
      excludedCount += 1;
      continue;
    }

    const geo = satellite.eciToGeodetic(pos, gmst);
    const altKm = geo.height;
    const absLat = Math.abs(satellite.degreesLat(geo.latitude));
    if (!Number.isFinite(altKm)) {
      excludedCount += 1;
      continue;
    }

    validCount += 1;
    if (altKm < minAltKm || altKm >= maxAltKm) {
      outOfRangeCount += 1;
      continue;
    }

    const idx = Math.floor((altKm - minAltKm) / binSizeKm);
    const bin = bins[idx];
    bin.count += 1;
    if (obj.type === 'satellite') bin.satellites += 1;
    else bin.debris += 1;
    if (absLat < 30) bin.latBands.low += 1;
    else if (absLat < 60) bin.latBands.mid += 1;
    else bin.latBands.polar += 1;
  }

  let maxCount = 0;
  let maxDensity = 0;
  for (const b of bins) {
    b.densityPer1e6Km3 = (b.count / b.volumeKm3) * 1e6;
    if (b.count > maxCount) maxCount = b.count;
    if (b.densityPer1e6Km3 > maxDensity) maxDensity = b.densityPer1e6Km3;
  }

  return {
    bins,
    validCount,
    inRangeCount: validCount - outOfRangeCount,
    outOfRangeCount,
    excludedCount,
    maxCount,
    maxDensity,
    reconciled: bins.reduce((s, b) => s + b.count, 0) + outOfRangeCount === validCount,
    normalizationNote:
      'Selected-catalog count normalized by spherical shell volume V = 4/3 π (r_outer³ − r_inner³), NOT collision probability.',
  };
}

/**
 * Counts valid objects strictly within [minAltKm, maxAltKm] for the assistant & density tools.
 */
export function countObjectsInAltitudeRange({
  catalog,
  dateMs = Date.now(),
  minAltKm = 750,
  maxAltKm = 850,
  typeFilter = 'debris',
}) {
  if (!catalog?.objects) return { count: 0, totalChecked: 0, excluded: 0 };
  const date = new Date(dateMs);
  const gmst = satellite.gstime(date);
  let count = 0;
  let totalChecked = 0;
  let excluded = 0;

  for (const obj of catalog.objects) {
    if (typeFilter !== 'all' && obj.type !== typeFilter) continue;
    totalChecked += 1;
    try {
      const pv = satellite.propagate(obj.satrec, date);
      const pos = pv?.position;
      if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) {
        excluded += 1;
        continue;
      }
      const alt = satellite.eciToGeodetic(pos, gmst).height;
      if (alt >= minAltKm && alt <= maxAltKm) {
        count += 1;
      }
    } catch {
      excluded += 1;
    }
  }
  return { count, totalChecked, excluded, minAltKm, maxAltKm, typeFilter };
}

/**
 * Computes ground-track segments broken cleanly at the antimeridian (±180° date line).
 */
export function computeGroundTrackSegments({
  satrec,
  centerMs = Date.now(),
  durationMin = 100,
  stepSec = 20,
}) {
  if (!satrec) return [];
  const segments = [];
  let current = [];
  let prevLon = null;
  const startMs = centerMs - (durationMin * 0.25) * 60 * 1000;
  const endMs = centerMs + (durationMin * 0.75) * 60 * 1000;

  for (let tMs = startMs; tMs <= endMs; tMs += stepSec * 1000) {
    let pv = null;
    try {
      pv = satellite.propagate(satrec, new Date(tMs));
    } catch {
      pv = null;
    }
    const pos = pv?.position;
    if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      prevLon = null;
      continue;
    }
    const gmst = satellite.gstime(new Date(tMs));
    const geo = satellite.eciToGeodetic(pos, gmst);
    const lat = satellite.degreesLat(geo.latitude);
    const lon = satellite.degreesLong(geo.longitude);

    // Clean date-line break!
    if (prevLon !== null && Math.abs(lon - prevLon) > 180) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    }
    current.push({ tMs, lat, lon, altKm: geo.height });
    prevLon = lon;
  }

  if (current.length > 0) segments.push(current);
  return segments;
}

/**
 * Predicts observer passes (rise, max elevation, set) and distinguishes geometric
 * above-horizon passes from potential optical visibility (sunlit sat + dark observer).
 */
export function computeObserverPasses({
  satrec,
  observerLatDeg,
  observerLonDeg,
  observerHeightKm = 0.92,
  startMs = Date.now(),
  hours = 24,
  stepSec = 30,
  minElevationDeg = 10,
}) {
  if (!satrec) return [];
  const obsGd = {
    longitude: observerLonDeg * DEG2RAD,
    latitude: observerLatDeg * DEG2RAD,
    height: observerHeightKm,
  };

  const endMs = startMs + hours * 3600 * 1000;
  const passes = [];
  let currentPass = null;

  for (let tMs = startMs; tMs <= endMs; tMs += stepSec * 1000) {
    const date = new Date(tMs);
    let pv = null;
    try {
      pv = satellite.propagate(satrec, date);
    } catch {
      continue;
    }
    const pos = pv?.position;
    if (!pos || typeof pos === 'boolean' || !Number.isFinite(pos.x)) continue;

    const gmst = satellite.gstime(date);
    const ecf = satellite.eciToEcf(pos, gmst);
    const look = satellite.ecfToLookAngles(obsGd, ecf);
    const elDeg = look.elevation * RAD2DEG;
    const azDeg = ((look.azimuth * RAD2DEG) % 360 + 360) % 360;

    if (elDeg >= minElevationDeg) {
      const sunDir = getSunDirectionEci(tMs);
      const inShadow = isObjectInEarthShadow(pos, sunDir);
      const obsEci = satellite.ecfToEci(satellite.geodeticToEcf(obsGd), gmst);
      const obsLen = Math.hypot(obsEci.x, obsEci.y, obsEci.z) || 1;
      const obsSunCos = (obsEci.x * sunDir.x + obsEci.y * sunDir.y + obsEci.z * sunDir.z) / obsLen;
      const observerDark = obsSunCos < -0.1; // civil/nautical twilight approximation
      const opticalCandidate = !inShadow && observerDark;

      if (!currentPass) {
        currentPass = {
          riseMs: tMs,
          riseAzDeg: azDeg,
          maxElDeg: elDeg,
          maxElMs: tMs,
          setMs: tMs,
          setAzDeg: azDeg,
          opticalCandidate,
          inShadowAtMax: inShadow,
        };
      } else {
        currentPass.setMs = tMs;
        currentPass.setAzDeg = azDeg;
        if (elDeg > currentPass.maxElDeg) {
          currentPass.maxElDeg = elDeg;
          currentPass.maxElMs = tMs;
          currentPass.inShadowAtMax = inShadow;
        }
        if (opticalCandidate) currentPass.opticalCandidate = true;
      }
    } else if (currentPass) {
      passes.push({
        ...currentPass,
        durationMin: Number(((currentPass.setMs - currentPass.riseMs) / 60000).toFixed(1)),
      });
      currentPass = null;
    }
  }

  if (currentPass) {
    passes.push({
      ...currentPass,
      durationMin: Number(((currentPass.setMs - currentPass.riseMs) / 60000).toFixed(1)),
    });
  }

  return passes;
}
