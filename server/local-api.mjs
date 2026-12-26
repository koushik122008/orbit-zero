import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isCloudEnabled,
  createDynamoRepository,
  createNotificationAdapter,
  createBedrockAdapter,
} from './adapters/awsAdapters.mjs';
import {
  detectAiProvider,
  askAiAgent,
} from './adapters/aiAgentAdapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

// Load .env cleanly into process.env on server startup (existing shell env takes precedence)
function loadDotEnvIntoProcess() {
  const envPath = path.join(PROJECT_ROOT, '.env');
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key) {
        // Project .env overrides stale global shell variables cleanly
        process.env[key] = val;
      }
    }
  } catch {
    // .env optional
  }
}
loadDotEnvIntoProcess();

const PORT = Number(process.env.ORBIT_API_PORT || 8787);
const sharedStore = new Map();
const notifications = createNotificationAdapter({ mode: 'local-preview' });
const bedrock = createBedrockAdapter({
  enabled: isCloudEnabled() && Boolean(process.env.BEDROCK_MODEL_ID),
  region: process.env.AWS_REGION || 'ap-southeast-2',
  modelId: process.env.BEDROCK_MODEL_ID || '',
});

// Sliding-window rate limiter per IP
const rateBuckets = new Map();
function allowRequest(ip, limit = 60, windowMs = 60000) {
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter((t) => now - t < windowMs);
  if (bucket.length >= limit) return false;
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  return true;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req, maxBytes = 65536) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBytes) {
      throw new Error('Payload too large.');
    }
  }
  return JSON.parse(body || '{}');
}

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || 'local';
  if (!allowRequest(ip)) {
    return sendJson(res, 429, { error: 'Rate limit exceeded.' });
  }

  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  if (url.pathname === '/api/health' && req.method === 'GET') {
    const ai = detectAiProvider(process.env);
    return sendJson(res, 200, {
      ok: true,
      mode: isCloudEnabled() ? 'cloud-configured' : 'local-only',
      aiConfigured: ai.provider !== 'none',
      aiProvider: ai.provider,
      aiProviderLabel: ai.label,
      aiModel: ai.model || null,
      bedrockEnabled: Boolean(process.env.BEDROCK_MODEL_ID) && isCloudEnabled(),
      timestampUtc: new Date().toISOString(),
    });
  }

  if (url.pathname === '/api/notifications/inbox' && req.method === 'GET') {
    return sendJson(res, 200, {
      mode: 'local-preview',
      items: notifications.getInbox(),
    });
  }

  if (url.pathname === '/api/watchlists' && req.method === 'GET') {
    const userId = req.headers['x-dev-user-id'];
    if (!userId) return sendJson(res, 401, { error: 'Missing X-Dev-User-Id header.' });
    const repo = createDynamoRepository({ userId: String(userId), store: sharedStore });
    return sendJson(res, 200, repo.list('watchlist'));
  }

  if (url.pathname === '/api/assistant/ask' && req.method === 'POST') {
    try {
      const parsed = await readJsonBody(req);
      const question = String(parsed.question || '').trim();
      if (!question) return sendJson(res, 400, { error: 'Question is required.' });

      const result = await askAiAgent({
        question,
        history: parsed.history ?? [],
        groundedContext: parsed.groundedContext ?? null,
        deterministicResult: parsed.deterministicResult ?? null,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request.' });
    }
  }

  if (url.pathname === '/api/assistant/explain' && req.method === 'POST') {
    try {
      const parsed = await readJsonBody(req);
      const out = await bedrock.explain({
        question: String(parsed.question || ''),
        deterministicResult: parsed.deterministicResult || {},
      });
      return sendJson(res, 200, out);
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON payload.' });
    }
  }

  return sendJson(res, 404, { error: 'Not found' });
});

if (process.argv[1]?.endsWith('local-api.mjs')) {
  const ai = detectAiProvider(process.env);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(
      `[orbit-zero-api] Listening at http://127.0.0.1:${PORT} | AI: ${
        ai.provider === 'none' ? 'offline (add key to .env)' : `${ai.label} (${ai.model})`
      }`,
    );
  });
}

export { server };
