import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_LLM_BACKOFF_SCHEDULE_MS,
  FreeLlmBackoffTracker,
  normalizeOpenAiBaseUrl,
  parseNarrativeJsonContent,
  parseRetryAfterMs,
  requestFreeLlmChat,
} from '../src/lib/ai/llmJudge';

test('normalizeOpenAiBaseUrl handles bare host, /v1, and /v1/chat/completions', () => {
  assert.equal(normalizeOpenAiBaseUrl('http://127.0.0.1:3001'), 'http://127.0.0.1:3001/v1');
  assert.equal(normalizeOpenAiBaseUrl('http://127.0.0.1:3001/'), 'http://127.0.0.1:3001/v1');
  assert.equal(normalizeOpenAiBaseUrl('http://127.0.0.1:3001/v1'), 'http://127.0.0.1:3001/v1');
  assert.equal(
    normalizeOpenAiBaseUrl('http://192.168.1.42:3001/v1/chat/completions'),
    'http://192.168.1.42:3001/v1'
  );
  assert.equal(normalizeOpenAiBaseUrl(''), 'http://127.0.0.1:3001/v1');
});

test('parseNarrativeJsonContent parses markdown fenced JSON and clamps score to [0..45]', () => {
  const raw = [
    '```json',
    JSON.stringify({
      externalCatalyst: true,
      shillPatternDetected: false,
      narrativeStrength: 78,
      keywords: ['AI', 'Pump', 'Solana'],
      summary: 'Momentum organique fort.',
    }),
    '```',
  ].join('\n');

  const res = parseNarrativeJsonContent(raw, 'TEST');
  assert.equal(res.externalCatalyst, true);
  assert.equal(res.shillPatternDetected, false);
  assert.equal(res.narrativeStrength, 45);
  assert.deepEqual(res.keywords, ['AI', 'Pump', 'Solana']);
  assert.equal(res.summary, 'Momentum organique fort.');
});

test('parseNarrativeJsonContent handles shill alias and invalid JSON gracefully', () => {
  const raw = 'Analysis: {"narrativeStrength": -5, "shill": true, "summary": "Spam détecté."}';
  const res = parseNarrativeJsonContent(raw, 'SHILL');
  assert.equal(res.narrativeStrength, 0);
  assert.equal(res.shillPatternDetected, true);
  assert.deepEqual(res.keywords, ['SHILL']);

  const broken = parseNarrativeJsonContent('not json at all', 'FALLBACK');
  assert.equal(broken.narrativeStrength, 20);
  assert.deepEqual(broken.keywords, ['FALLBACK']);
});

test('FreeLlmBackoffTracker applies 2m -> 6m -> 15m -> 45m schedule and resets on success', () => {
  const tracker = new FreeLlmBackoffTracker();
  const t0 = 1_700_000_000_000;
  assert.equal(tracker.getStatus(true, t0).state, 'offline');
  assert.equal(tracker.getStatus(false, t0).state, 'unconfigured');
  assert.equal(tracker.canAttempt(t0), true);

  const d1 = tracker.recordFailure('HTTP 429', 429, t0);
  assert.equal(d1, FREE_LLM_BACKOFF_SCHEDULE_MS[0]); // 6m
  assert.equal(tracker.canAttempt(t0 + 60_000), false);
  assert.equal(tracker.getStatus(true, t0 + 60_000).state, 'backoff');
  assert.equal(tracker.canAttempt(t0 + d1), true);

  const d2 = tracker.recordFailure('HTTP 429', 429, t0 + d1);
  assert.equal(d2, FREE_LLM_BACKOFF_SCHEDULE_MS[1]); // 12m
  const d3 = tracker.recordFailure('HTTP 429', 429, t0 + d1 + d2);
  assert.equal(d3, FREE_LLM_BACKOFF_SCHEDULE_MS[2]); // 24m
  const d4 = tracker.recordFailure('HTTP 429', 429, t0 + d1 + d2 + d3);
  assert.equal(d4, FREE_LLM_BACKOFF_SCHEDULE_MS[3]); // 60m cap
  const d5 = tracker.recordFailure('HTTP 429', 429, t0 + d1 + d2 + d3 + d4);
  assert.equal(d5, FREE_LLM_BACKOFF_SCHEDULE_MS[3]); // stays capped at 60m

  tracker.recordSuccess(t0 + d1 + d2 + d3 + d4 + d5);
  const st = tracker.getStatus(true, t0 + d1 + d2 + d3 + d4 + d5 + 1000);
  assert.equal(st.state, 'online');
  assert.equal(st.consecutiveFailures, 0);
  assert.equal(st.backoffUntil, null);
});

test('requestFreeLlmChat enters backoff on mocked HTTP 429 and skips subsequent network calls', async () => {
  const tracker = new FreeLlmBackoffTracker();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const first = await requestFreeLlmChat(
      { baseUrl: 'https://freellmapi.com/v1', apiKey: 'test-key', model: 'auto' },
      [{ role: 'user', content: 'ping' }],
      { tracker }
    );
    assert.equal(first.ok, false);
    if (!first.ok) {
      assert.equal(first.statusCode, 429);
    }
    assert.equal(fetchCalls, 1);
    assert.equal(tracker.getStatus(true).state, 'backoff');

    // Second call during backoff must not invoke fetch
    const second = await requestFreeLlmChat(
      { baseUrl: 'https://freellmapi.com/v1', apiKey: 'test-key', model: 'auto' },
      [{ role: 'user', content: 'ping again' }],
      { tracker }
    );
    assert.equal(second.ok, false);
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('parseRetryAfterMs honors Retry-After numeric seconds on HTTP 429 instead of defaulting to long backoff', async () => {
  assert.equal(parseRetryAfterMs('45'), 45_000);
  assert.equal(parseRetryAfterMs('2'), 5_000); // clamped minimum 5s
  assert.equal(parseRetryAfterMs('invalid'), null);

  const tracker = new FreeLlmBackoffTracker();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: { message: 'Slow down' } }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Retry-After': '30' },
    })) as typeof fetch;

  try {
    const res = await requestFreeLlmChat(
      { baseUrl: 'https://freellmapi.com/v1', apiKey: 'test-key', model: 'auto' },
      [{ role: 'user', content: 'ping' }],
      { tracker }
    );
    assert.equal(res.ok, false);
    const st = tracker.getStatus(true);
    assert.equal(st.state, 'backoff');
    assert.ok(st.nextRetryInSeconds > 0 && st.nextRetryInSeconds <= 31);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


