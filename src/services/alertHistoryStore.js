const DB_NAME = 'orbit-zero-history-v2';
const DB_VERSION = 1;
const STORE_ALERTS = 'alerts';
const STORE_RUNS = 'runs';

export const RETENTION_DAYS = 7;
export const MAX_STORED_RUNS = 500;
export const MAX_STORED_ALERTS = 5000;

// Graceful in-memory fallback when IndexedDB is unavailable (Node tests / private mode)
let memAlerts = new Map();
let memRuns = new Map();

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ALERTS)) {
        const s = db.createObjectStore(STORE_ALERTS, { keyPath: 'id' });
        s.createIndex('tcaMs', 'tcaMs', { unique: false });
        s.createIndex('severity', 'severity', { unique: false });
        s.createIndex('runId', 'runId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_RUNS)) {
        const r = db.createObjectStore(STORE_RUNS, { keyPath: 'runId' });
        r.createIndex('screenedAt', 'screenedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Persists a completed real screening run & ALL non-simulated alerts (no 40-item cap).
 * Simulated events are deliberately excluded from real catalog history.
 */
export async function saveScreeningRun(runSummary, alerts = []) {
  const realAlerts = alerts.filter((a) => !a.isSimulated);
  const cutoffMs = Date.now() - RETENTION_DAYS * 24 * 3600 * 1000;

  if (!hasIndexedDb()) {
    memRuns.set(runSummary.runId, runSummary);
    for (const a of realAlerts) {
      memAlerts.set(a.id, { ...a, storedAtMs: Date.now() });
    }
    // Prune old
    for (const [id, item] of memAlerts.entries()) {
      if ((item.storedAtMs ?? 0) < cutoffMs) memAlerts.delete(id);
    }
    if (memAlerts.size > MAX_STORED_ALERTS) {
      const sorted = Array.from(memAlerts.values()).sort((a, b) => a.storedAtMs - b.storedAtMs);
      for (let i = 0; i < sorted.length - MAX_STORED_ALERTS; i++) {
        memAlerts.delete(sorted[i].id);
      }
    }
    return { savedAlerts: realAlerts.length, store: 'memory' };
  }

  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ALERTS, STORE_RUNS], 'readwrite');
    const aStore = tx.objectStore(STORE_ALERTS);
    const rStore = tx.objectStore(STORE_RUNS);

    rStore.put({ ...runSummary, savedAtMs: Date.now() });
    const nowMs = Date.now();
    for (const alert of realAlerts) {
      aStore.put({ ...alert, storedAtMs: nowMs });
    }

    tx.oncomplete = () => {
      db.close();
      resolve({ savedAlerts: realAlerts.length, store: 'indexeddb' });
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/**
 * Loads all persisted real alerts matching optional search/filter/sort/pagination criteria.
 */
export async function queryAlertHistory({
  query = '',
  severity = 'all',
  timeScope = 'all', // all | upcoming | past
  sortBy = 'tca', // tca | severity | separation
  sortDir = 'asc',
  page = 1,
  pageSize = 25,
  nowMs = Date.now(),
} = {}) {
  let all = [];

  if (!hasIndexedDb()) {
    all = Array.from(memAlerts.values());
  } else {
    const db = await openDb();
    all = await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_ALERTS], 'readonly');
      const req = tx.objectStore(STORE_ALERTS).getAll();
      req.onsuccess = () => {
        db.close();
        resolve(req.result ?? []);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  }

  const q = String(query || '').trim().toLowerCase();
  const filtered = all.filter((a) => {
    if (severity !== 'all' && a.severity !== severity) return false;
    if (timeScope === 'upcoming' && a.tcaMs < nowMs) return false;
    if (timeScope === 'past' && a.tcaMs >= nowMs) return false;
    if (q) {
      const hay = `${a.primaryName} ${a.primaryId} ${a.secondaryName} ${a.secondaryId} ${a.secondaryGroup ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const dir = sortDir === 'desc' ? -1 : 1;
  filtered.sort((a, b) => {
    if (sortBy === 'severity') {
      if ((a.severityRank ?? 9) !== (b.severityRank ?? 9)) {
        return ((a.severityRank ?? 9) - (b.severityRank ?? 9)) * dir;
      }
      return (a.tcaMs - b.tcaMs) * dir;
    }
    if (sortBy === 'separation') {
      return (a.missDistanceKm - b.missDistanceKm) * dir;
    }
    return (a.tcaMs - b.tcaMs) * dir;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
    upcomingCount: all.filter((a) => a.tcaMs >= nowMs).length,
    pastCount: all.filter((a) => a.tcaMs < nowMs).length,
  };
}

export async function clearAlertHistory() {
  memAlerts = new Map();
  memRuns = new Map();
  if (!hasIndexedDb()) return;
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ALERTS, STORE_RUNS], 'readwrite');
    tx.objectStore(STORE_ALERTS).clear();
    tx.objectStore(STORE_RUNS).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
