import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOpenAiBaseUrl, parseNarrativeJsonContent } from './llmJudge';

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
