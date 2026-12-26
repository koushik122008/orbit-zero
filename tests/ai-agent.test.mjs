import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYSTEM_PROMPT,
  detectAiProvider,
  buildGroundedUserMessage,
  askAiAgent,
} from '../server/adapters/aiAgentAdapter.mjs';

test('detectAiProvider auto-selects configured provider and respects AI_PROVIDER override', () => {
  assert.equal(detectAiProvider({}).provider, 'none');
  assert.equal(detectAiProvider({ GEMINI_API_KEY: 'test-g' }).provider, 'gemini');
  assert.equal(detectAiProvider({ GROQ_API_KEY: 'test-q' }).provider, 'groq');
  assert.equal(
    detectAiProvider({ GEMINI_API_KEY: 'test-g', OPENAI_API_KEY: 'test-o', AI_PROVIDER: 'openai' }).provider,
    'openai',
  );
  assert.equal(
    detectAiProvider({ GEMINI_API_KEY: 'test-g', AI_PROVIDER: 'anthropic' }).provider,
    'none',
  );
});

test('system prompt enforces natural chatbot tone and untrusted-data boundary', () => {
  assert.match(SYSTEM_PROMPT, /conversational assistant/i);
  assert.match(SYSTEM_PROMPT, /<mission_data>/);
  assert.match(SYSTEM_PROMPT, /Insufficient data/);
  assert.match(SYSTEM_PROMPT, /SIMULATED/);

  const msg = buildGroundedUserMessage({
    question: 'Where is ISS?',
    deterministicResult: { answer: 'ISS is at 420 km.' },
  });
  assert.match(msg, /<mission_data>/);
  assert.match(msg, /ISS is at 420 km\./);
});

test('askAiAgent falls back cleanly when unconfigured or upstream fails', async () => {
  const noKey = await askAiAgent({
    question: 'Where is ISS?',
    deterministicResult: { answer: 'ISS is at 420 km.' },
    env: {},
  });
  assert.equal(noKey.mode, 'offline-deterministic');
  assert.equal(noKey.answer, 'ISS is at 420 km.');

  const failedFetch = async () => ({
    ok: false,
    status: 503,
    statusText: 'Unavailable',
    json: async () => ({ error: { message: 'Overloaded' } }),
  });
  const onError = await askAiAgent({
    question: 'Where is ISS?',
    deterministicResult: { answer: 'ISS is at 420 km.' },
    env: { GEMINI_API_KEY: 'dummy-key' },
    fetchImpl: failedFetch,
  });
  assert.equal(onError.mode, 'offline-fallback');
  assert.equal(onError.answer, 'ISS is at 420 km.');
  assert.match(onError.fallbackReason, /Overloaded/);
});

test('askAiAgent parses Gemini and OpenAI-compatible responses cleanly', async () => {
  const geminiFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [
        { content: { parts: [{ text: 'ISS is at 420 km over the Pacific.' }] } },
      ],
    }),
  });
  const gRes = await askAiAgent({
    question: 'Where is ISS?',
    deterministicResult: { answer: 'fallback' },
    env: { GEMINI_API_KEY: 'dummy-key' },
    fetchImpl: geminiFetch,
  });
  assert.equal(gRes.mode, 'live-ai');
  assert.equal(gRes.provider, 'gemini');
  assert.equal(gRes.answer, 'ISS is at 420 km over the Pacific.');

  const groqFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content: 'Closest pass is 1.50 km at 13:24 UTC [SIMULATED].' } }],
    }),
  });
  const qRes = await askAiAgent({
    question: 'Closest?',
    deterministicResult: { answer: 'fallback' },
    env: { GROQ_API_KEY: 'dummy-key' },
    fetchImpl: groqFetch,
  });
  assert.equal(qRes.mode, 'live-ai');
  assert.equal(qRes.provider, 'groq');
  assert.match(qRes.answer, /1\.50 km/);
});
