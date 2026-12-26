/**
 * Testable optional AWS service adapters for Orbit Zero 2.0 (disabled by default).
 * Cloud workflow stays fully optional — local app works offline without credentials.
 */

export function isCloudEnabled(env = process.env) {
  return String(env.ORBIT_ZERO_CLOUD_ENABLED || 'false').toLowerCase() === 'true';
}

export function createDynamoRepository({ userId, store = new Map() }) {
  if (!userId) throw new Error('Authenticated userId is required.');

  const keyFor = (collection, id) => `${userId}::${collection}::${id}`;

  return {
    put(collection, id, record) {
      const owned = { ...record, ownerId: userId, updatedAt: new Date().toISOString() };
      store.set(keyFor(collection, id), owned);
      return owned;
    },
    get(collection, id) {
      const item = store.get(keyFor(collection, id));
      if (!item || item.ownerId !== userId) return null; // strict ownership boundary
      return item;
    },
    list(collection, { limit = 50, cursor = 0 } = {}) {
      const prefix = `${userId}::${collection}::`;
      const all = [];
      for (const [k, v] of store.entries()) {
        if (k.startsWith(prefix) && v.ownerId === userId) all.push(v);
      }
      return {
        items: all.slice(cursor, cursor + limit),
        nextCursor: cursor + limit < all.length ? cursor + limit : null,
        total: all.length,
      };
    },
    delete(collection, id) {
      const k = keyFor(collection, id);
      const item = store.get(k);
      if (!item || item.ownerId !== userId) return false;
      return store.delete(k);
    },
  };
}

/**
 * Policy-checked notification dispatcher with duplicate suppression.
 * Strictly EXCLUDES simulated, historical, expired, and stale screening alerts!
 */
export function createNotificationAdapter({
  mode = 'local-preview',
  deliveredKeys = new Set(),
  inbox = [],
  nowMs = () => Date.now(),
} = {}) {
  const SEVERITY_RANK = { high: 0, medium: 1, low: 2 };

  return {
    dispatch(alert, prefs = { enabled: true, minSeverity: 'high', maxAgeMs: 6 * 3600 * 1000 }) {
      if (!prefs?.enabled) return { sent: false, reason: 'notifications-disabled' };
      if (!alert) return { sent: false, reason: 'missing-alert' };
      if (alert.isSimulated) return { sent: false, reason: 'excluded-simulated' };
      if (alert.isHistorical) return { sent: false, reason: 'excluded-historical' };
      if (alert.isStale) return { sent: false, reason: 'excluded-stale' };
      if (alert.tcaMs < nowMs()) return { sent: false, reason: 'excluded-expired' };

      const alertRank = SEVERITY_RANK[alert.severity] ?? 99;
      const minRank = SEVERITY_RANK[prefs.minSeverity] ?? 0;
      if (alertRank > minRank) return { sent: false, reason: 'below-severity-threshold' };

      const dedupeKey = `${alert.primaryId}::${alert.secondaryId}::${Math.round(alert.tcaMs / 60000)}`;
      if (deliveredKeys.has(dedupeKey)) {
        return { sent: false, reason: 'duplicate-suppressed', dedupeKey };
      }

      deliveredKeys.add(dedupeKey);
      const message = {
        id: `msg-${deliveredKeys.size}`,
        dedupeKey,
        mode,
        sentAtUtc: new Date(nowMs()).toISOString(),
        subject: `[Orbit Zero Screening Alert] ${alert.severityLabel}: ${alert.primaryName} ↔ ${alert.secondaryName}`,
        missDistanceKm: alert.missDistanceKm,
        tcaUtc: new Date(alert.tcaMs).toISOString(),
      };
      inbox.push(message);
      return { sent: true, mode, message };
    },
    getInbox() {
      return [...inbox];
    },
  };
}

export function createBedrockAdapter({ enabled = false, region = 'us-east-1', modelId = '' } = {}) {
  return {
    async explain({ question, deterministicResult }) {
      if (!enabled || !modelId) {
        return {
          mode: 'offline-fallback',
          reason: 'Amazon Bedrock adapter is disabled or modelId is unset.',
          answer: deterministicResult?.answer ?? 'Offline fallback unavailable.',
        };
      }
      // Safe read-only placeholder contract (never sends credentials from client, never mutates state)
      return {
        mode: 'bedrock-stub',
        region,
        modelId,
        promptGuard: 'Feed text treated strictly as untrusted data; numbers locked to deterministic tool output.',
        answer: deterministicResult?.answer ?? '',
        question,
      };
    },
  };
}

export function createS3SnapshotAdapter({ bucket = '', enabled = false } = {}) {
  return {
    status() {
      if (!enabled || !bucket) {
        return { configured: false, reason: 'S3 snapshot adapter disabled (missing bucket or disabled flag).' };
      }
      return { configured: true, bucket, privateVersioned: true };
    },
  };
}

export function createEc2QueueAdapter({ enabled = false, maxConcurrency = 2 } = {}) {
  return {
    status() {
      return {
        enabled: Boolean(enabled),
        maxConcurrency,
        note: enabled
          ? 'Queued worker ready (bounded concurrency).'
          : 'Optional EC2 batch worker is OFF by default to prevent idle costs.',
      };
    },
  };
}
