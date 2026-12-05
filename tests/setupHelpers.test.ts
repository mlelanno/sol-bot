import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildMaskedSetupStatus,
  generateDashboardApiKey,
  isSetupWriteAuthorized,
  maskSecret,
  parseEnvContent,
  sanitizeEnvValue,
  serializeEnvWithUpdates,
  validateProviderProbeUrl,
  writeEnvFileAtomically,
} from '../src/server/setupHelpers';

test('setupHelpers masks secrets cleanly and strips CRLF/null bytes from .env writes', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('short'), '••••');
  assert.equal(maskSecret('td_live_1234567890abcdef'), 'td_l••••cdef');

  assert.equal(sanitizeEnvValue("abc\r\ndef=injected\0"), 'abc def=injected');

  const initialEnv = [
    '# Header comment preserved',
    'FREELLMAPI_URL=http://127.0.0.1:3001/v1',
    'CUSTOM_UNMANAGED=keep_me',
    '',
  ].join('\n');

  const updated = serializeEnvWithUpdates(initialEnv, {
    FREELLMAPI_URL: 'http://192.168.1.50:3001/v1',
    HELIUS_RPC_URL: 'https://mainnet.helius-rpc.com/?api-key=secret123',
    EVIL_KEY: 'should_be_ignored',
  });

  assert.match(updated, /# Header comment preserved/);
  assert.match(updated, /CUSTOM_UNMANAGED=keep_me/);
  assert.match(updated, /FREELLMAPI_URL=http:\/\/192\.168\.1\.50:3001\/v1/);
  assert.match(updated, /HELIUS_RPC_URL=https:\/\/mainnet\.helius-rpc\.com\/\?api-key=secret123/);
  assert.ok(!updated.includes('EVIL_KEY'));

  const parsed = parseEnvContent(updated);
  assert.equal(parsed.get('CUSTOM_UNMANAGED'), 'keep_me');
  assert.equal(parsed.get('FREELLMAPI_URL'), 'http://192.168.1.50:3001/v1');
});

test('writeEnvFileAtomically persists .env inside root and buildMaskedSetupStatus never leaks raw secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trenchdesk-setup-'));
  try {
    const key = generateDashboardApiKey();
    assert.ok(key.startsWith('td_live_'));
    assert.ok(key.length >= 40);

    const { envPath, updatedKeys } = writeEnvFileAtomically(tmpDir, {
      HELIUS_API_KEY: 'helius_super_secret_token_999',
      DASHBOARD_API_KEY: key,
      FREELLMAPI_URL: 'http://127.0.0.1:3001/v1',
    });

    assert.equal(envPath, path.join(tmpDir, '.env'));
    assert.deepEqual(updatedKeys.sort(), ['DASHBOARD_API_KEY', 'FREELLMAPI_URL', 'HELIUS_API_KEY']);

    const status = buildMaskedSetupStatus({
      env: {},
      envFileExists: true,
      envFileValues: parseEnvContent(fs.readFileSync(envPath, 'utf8')),
      remoteIp: '127.0.0.1',
      providedApiKey: '',
    });

    const heliusField = status.fields.find((f) => f.key === 'HELIUS_API_KEY');
    assert.ok(heliusField);
    assert.equal(heliusField.configured, true);
    assert.equal(heliusField.value, '');
    assert.equal(heliusField.maskedPreview, 'heli••••_999');
    assert.ok(!JSON.stringify(status).includes('helius_super_secret_token_999'));
    assert.ok(!JSON.stringify(status).includes(key));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateProviderProbeUrl blocks cloud metadata SSRF and non-HTTP protocols', () => {
  assert.equal(validateProviderProbeUrl('http://169.254.169.254/latest/meta-data', { allowLocalNetwork: true }).ok, false);
  assert.equal(validateProviderProbeUrl('http://metadata.google.internal/', { allowLocalNetwork: true }).ok, false);
  assert.equal(validateProviderProbeUrl('file:///etc/passwd', { allowLocalNetwork: true }).ok, false);
  assert.equal(validateProviderProbeUrl('http://127.0.0.1:8080/rpc', { allowLocalNetwork: false }).ok, false);
  assert.equal(validateProviderProbeUrl('http://127.0.0.1:3001/v1', { allowLocalNetwork: true }).ok, true);
  assert.equal(validateProviderProbeUrl('https://mainnet.helius-rpc.com/?api-key=abc', { allowLocalNetwork: false }).ok, true);
});

test('isSetupWriteAuthorized enforces loopback on unconfigured install and x-api-key once DASHBOARD_API_KEY exists', () => {
  assert.equal(
    isSetupWriteAuthorized({
      configuredDashboardKey: '',
      remoteIp: '127.0.0.1',
    }).allowed,
    true
  );

  assert.equal(
    isSetupWriteAuthorized({
      configuredDashboardKey: '',
      remoteIp: '203.0.113.45',
    }).allowed,
    false
  );

  assert.equal(
    isSetupWriteAuthorized({
      configuredDashboardKey: '',
      remoteIp: '203.0.113.45',
      bootstrapTokenExpected: 'setup-abc-123',
      bootstrapTokenProvided: 'setup-abc-123',
    }).allowed,
    true
  );

  assert.equal(
    isSetupWriteAuthorized({
      configuredDashboardKey: 'td_live_secret_key',
      remoteIp: '127.0.0.1',
      providedApiKey: 'wrong_key',
    }).allowed,
    false
  );

  assert.equal(
    isSetupWriteAuthorized({
      configuredDashboardKey: 'td_live_secret_key',
      remoteIp: '203.0.113.45',
      providedApiKey: 'td_live_secret_key',
    }).allowed,
    true
  );
});
