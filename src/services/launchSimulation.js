export const MU_EARTH_KM3_S2 = 398600.4418;
export const EARTH_RADIUS_KM = 6371.0;
export const EARTH_UNIT_RADIUS = 1.0;
export const KM_TO_WORLD = EARTH_UNIT_RADIUS / EARTH_RADIUS_KM;
export const OMEGA_EARTH_RAD_S = 7.2921159e-5; // Sidereal rotation rate (rad/s)

export const MIN_ALTITUDE_KM = 300;
export const MAX_ALTITUDE_KM = 2000;
export const ASCENT_DURATION_S = 510; // ~8.5 minutes simplified ascent to insertion
export const ASCENT_DOWNRANGE_RAD = 0.24; // ~1,530 km downrange insertion arc

export const SPEED_MULTIPLIERS = [1, 10, 30, 60, 180, 500];

export const LAUNCH_SITES = [
  {
    id: 'kourou',
    name: 'Guiana Space Centre (Kourou)',
    lat: 5.236,
    lon: -52.768,
    region: 'French Guiana',
  },
  {
    id: 'sriharikota',
    name: 'Satish Dhawan (Sriharikota)',
    lat: 13.7199,
    lon: 80.2304,
    region: 'India',
  },
  {
    id: 'kennedy',
    name: 'Kennedy Space Center (LC-39A)',
    lat: 28.6084,
    lon: -80.6041,
    region: 'USA',
  },
  {
    id: 'tanegashima',
    name: 'Tanegashima Space Center',
    lat: 30.4008,
    lon: 130.97,
    region: 'Japan',
  },
  {
    id: 'vandenberg',
    name: 'Vandenberg SFB',
    lat: 34.742,
    lon: -120.5724,
    region: 'USA',
  },
  {
    id: 'baikonur',
    name: 'Baikonur Cosmodrome',
    lat: 45.9646,
    lon: 63.3052,
    region: 'Kazakhstan',
  },
];

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function wrapLongitudeDeg(deg) {
  return ((((deg + 540) % 360) + 360) % 360) - 180;
}

export function getLaunchSiteById(id) {
  return LAUNCH_SITES.find((s) => s.id === id) ?? LAUNCH_SITES[2];
}

/**
 * Validates launch simulation inputs.
 * Enforces physical constraint: inclination cannot be lower than |launch site latitude|
 * (and for retrograde orbits, cannot exceed 180° - |latitude|).
 */
export function validateLaunchParams({ name, site, altitudeKm, inclinationDeg }) {
  const errors = {};
  const trimmedName = String(name ?? '').trim();

  if (!trimmedName) {
    errors.name = 'Enter a satellite name for the simulation.';
  }

  const alt = Number(altitudeKm);
  if (!Number.isFinite(alt) || alt < MIN_ALTITUDE_KM || alt > MAX_ALTITUDE_KM) {
    errors.altitudeKm = `Target altitude must be between ${MIN_ALTITUDE_KM} and ${MAX_ALTITUDE_KM} km.`;
  }

  const inc = Number(inclinationDeg);
  const absLat = Math.abs(site.lat);
  const minInc = absLat;
  const maxInc = 180 - absLat;

  if (!Number.isFinite(inc) || inc < 0 || inc > 180) {
    errors.inclinationDeg = 'Inclination must be between 0° and 180°.';
  } else if (inc < minInc) {
    errors.inclinationDeg = `Inclination (${inc.toFixed(1)}°) is lower than ${site.name}'s latitude (${absLat.toFixed(2)}°). Every great-circle orbit launched directly from this site crosses at least ±${absLat.toFixed(2)}° latitude, so reaching ${inc.toFixed(1)}° directly is physically impossible without an out-of-plane dogleg burn. Use at least ${Math.ceil(absLat * 10) / 10}°.`;
  } else if (inc > maxInc) {
    errors.inclinationDeg = `Retrograde inclination (${inc.toFixed(1)}°) exceeds the ${maxInc.toFixed(2)}° limit for ${site.name} (${absLat.toFixed(2)}° latitude) without an out-of-plane dogleg burn.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Converts a spherical ECI position (radius km, unit vector) into Three.js coordinates
 * matching Earth's SphereGeometry UV mapping (X = +x_eci, Y = +z_eci, Z = -y_eci).
 */
export function eciKmToThree(xKm, yKm, zKm) {
  return {
    x: xKm * KM_TO_WORLD,
    y: zKm * KM_TO_WORLD,
    z: -yKm * KM_TO_WORLD,
  };
}

/**
 * Converts a rotating Earth surface point (latDeg, lonDeg) at Earth sidereal angle `gmst`
 * into Three.js world coordinates inside the tilted Earth group.
 */
export function surfacePointToThree(latDeg, lonDeg, gmstRad, radiusWorld = EARTH_UNIT_RADIUS) {
  const lat = latDeg * DEG2RAD;
  const ra = lonDeg * DEG2RAD + gmstRad;
  const cosLat = Math.cos(lat);
  const xEci = Math.cos(ra) * cosLat;
  const yEci = Math.sin(ra) * cosLat;
  const zEci = Math.sin(lat);
  return {
    x: xEci * radiusWorld,
    y: zEci * radiusWorld,
    z: -yEci * radiusWorld,
  };
}

/**
 * Creates a deterministic orbital simulation state from validated launch parameters.
 */
export function createLaunchConfig({ name, site, altitudeKm, inclinationDeg, gmst0 = 0 }) {
  const alt = Number(altitudeKm);
  const incDeg = Number(inclinationDeg);
  const incRad = incDeg * DEG2RAD;
  const lat0Rad = site.lat * DEG2RAD;
  const lon0Rad = site.lon * DEG2RAD;
  const ra0Rad = lon0Rad + gmst0;

  const orbitRadiusKm = EARTH_RADIUS_KM + alt;
  const orbitalSpeedKmS = Math.sqrt(MU_EARTH_KM3_S2 / orbitRadiusKm);
  const orbitalPeriodS = 2 * Math.PI * Math.sqrt((orbitRadiusKm ** 3) / MU_EARTH_KM3_S2);
  const meanMotionRadS = (2 * Math.PI) / orbitalPeriodS;

  // Solve argument of latitude u0 and RAAN (omega) so the great-circle orbit passes
  // directly over the launch site at t = 0 on an ascending trajectory.
  let u0Rad = 0;
  let raanRad = ra0Rad;

  const sinInc = Math.sin(incRad);
  if (Math.abs(sinInc) < 1e-6) {
    u0Rad = 0;
    raanRad = ra0Rad;
  } else {
    const ratio = Math.max(-1, Math.min(1, Math.sin(lat0Rad) / sinInc));
    u0Rad = Math.asin(ratio);
    const deltaRa = Math.atan2(Math.cos(incRad) * Math.sin(u0Rad), Math.cos(u0Rad));
    raanRad = ra0Rad - deltaRa;
  }

  return {
    name: String(name).trim(),
    site,
    targetAltitudeKm: alt,
    inclinationDeg: incDeg,
    incRad,
    raanRad,
    u0Rad,
    gmst0,
    orbitRadiusKm,
    orbitalSpeedKmS,
    orbitalPeriodS,
    meanMotionRadS,
    ascentDurationS: ASCENT_DURATION_S,
    ascentDownrangeRad: ASCENT_DOWNRANGE_RAD,
  };
}

function orbitalPointEci(config, uRad, radiusKm) {
  const cosO = Math.cos(config.raanRad);
  const sinO = Math.sin(config.raanRad);
  const cosU = Math.cos(uRad);
  const sinU = Math.sin(uRad);
  const cosI = Math.cos(config.incRad);
  const sinI = Math.sin(config.incRad);

  return {
    x: radiusKm * (cosO * cosU - sinO * sinU * cosI),
    y: radiusKm * (sinO * cosU + cosO * sinU * cosI),
    z: radiusKm * (sinU * sinI),
  };
}

/**
 * Evaluates the spacecraft's position, velocity, ground track, and flight phase
 * at elapsed mission time `tSec` (including Earth's sidereal rotation).
 */
export function evaluateLaunchState(config, tSec) {
  const t = Math.max(0, tSec);
  const gmst = config.gmst0 + OMEGA_EARTH_RAD_S * t;

  let phase = 'ORBIT';
  let altitudeKm = config.targetAltitudeKm;
  let speedKmS = config.orbitalSpeedKmS;
  let uRad = config.u0Rad;
  let ascentProgress = 1;

  if (t < config.ascentDurationS) {
    phase = 'ASCENT';
    const s = t / config.ascentDurationS;
    ascentProgress = s;

    // Smoothstep altitude profile (vertical zero-rate liftoff, flat circularization at MECO)
    const smooth = s * s * (3 - 2 * s);
    altitudeKm = config.targetAltitudeKm * smooth;

    // Downrange arc accelerates smoothly into orbital insertion
    const downrange = config.ascentDownrangeRad * s * s;
    uRad = config.u0Rad + downrange;

    // Speed ramps smoothly from liftoff thrust up to exact circular orbital velocity
    const padRotationalSpeed =
      OMEGA_EARTH_RAD_S * EARTH_RADIUS_KM * Math.cos(config.site.lat * DEG2RAD);
    const speedBlend = Math.pow(s, 1.35);
    speedKmS =
      padRotationalSpeed +
      (config.orbitalSpeedKmS - padRotationalSpeed) * speedBlend;
  } else {
    phase = 'ORBIT';
    const orbitTime = t - config.ascentDurationS;
    uRad = config.u0Rad + config.ascentDownrangeRad + config.meanMotionRadS * orbitTime;
    altitudeKm = config.targetAltitudeKm;
    speedKmS = config.orbitalSpeedKmS;
  }

  const radiusKm = EARTH_RADIUS_KM + altitudeKm;
  const eci = orbitalPointEci(config, uRad, radiusKm);
  const threePos = eciKmToThree(eci.x, eci.y, eci.z);

  const latDeg = Math.asin(Math.max(-1, Math.min(1, eci.z / radiusKm))) * RAD2DEG;
  const eciLonRad = Math.atan2(eci.y, eci.x);
  const lonDeg = wrapLongitudeDeg((eciLonRad - gmst) * RAD2DEG);

  // Exact great-circle downrange distance (km) from rotating launch site
  const siteLatRad = config.site.lat * DEG2RAD;
  const siteRaRad = config.site.lon * DEG2RAD + gmst;
  const cosSiteLat = Math.cos(siteLatRad);
  const padUnitX = Math.cos(siteRaRad) * cosSiteLat;
  const padUnitY = Math.sin(siteRaRad) * cosSiteLat;
  const padUnitZ = Math.sin(siteLatRad);

  const craftUnitX = eci.x / radiusKm;
  const craftUnitY = eci.y / radiusKm;
  const craftUnitZ = eci.z / radiusKm;
  const cosAngle = Math.max(
    -1,
    Math.min(1, padUnitX * craftUnitX + padUnitY * craftUnitY + padUnitZ * craftUnitZ),
  );
  const downrangeKm = EARTH_RADIUS_KM * Math.acos(cosAngle);

  // Exact 3D straight-line slant range (km) from launch pad to spacecraft
  const dx = eci.x - padUnitX * EARTH_RADIUS_KM;
  const dy = eci.y - padUnitY * EARTH_RADIUS_KM;
  const dz = eci.z - padUnitZ * EARTH_RADIUS_KM;
  const slantRangeKm = Math.sqrt(dx * dx + dy * dy + dz * dz);

  return {
    tSec: t,
    gmst,
    phase,
    ascentProgress,
    uRad,
    altitudeKm,
    speedKmS,
    downrangeKm,
    slantRangeKm,
    latDeg,
    lonDeg,
    periodMin: config.orbitalPeriodS / 60,
    threePos,
  };
}

/**
 * Computes predicted next full orbit polyline (dashed line) starting from the
 * spacecraft's current position in ECI.
 */
export function buildPredictedOrbitPoints(config, state, segments = 180) {
  const pts = new Float32Array((segments + 1) * 3);

  for (let i = 0; i <= segments; i++) {
    const frac = i / segments;
    let u;
    let radiusKm;

    if (state.phase === 'ASCENT' && frac < 0.08) {
      // Short continuation arc from current ascent position up to insertion, then full orbit
      const tFuture =
        state.tSec + frac * config.orbitalPeriodS * 0.25;
      const fut = evaluateLaunchState(config, tFuture);
      pts[i * 3] = fut.threePos.x;
      pts[i * 3 + 1] = fut.threePos.y;
      pts[i * 3 + 2] = fut.threePos.z;
      continue;
    }

    if (state.phase === 'ASCENT') {
      const insertU = config.u0Rad + config.ascentDownrangeRad;
      const remFrac = (frac - 0.08) / 0.92;
      u = insertU + remFrac * Math.PI * 2;
      radiusKm = config.orbitRadiusKm;
    } else {
      u = state.uRad + frac * Math.PI * 2;
      radiusKm = config.orbitRadiusKm;
    }

    const eci = orbitalPointEci(config, u, radiusKm);
    const p = eciKmToThree(eci.x, eci.y, eci.z);
    pts[i * 3] = p.x;
    pts[i * 3 + 1] = p.y;
    pts[i * 3 + 2] = p.z;
  }

  return pts;
}

export function formatMissionClock(tSec) {
  const total = Math.max(0, Math.floor(tSec));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `T+${String(hrs).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `T+${mm}:${ss}`;
}
