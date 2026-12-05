import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createApiAuthMiddleware,
  createWebhookAuthMiddleware,
  logSecurityEnvWarnings,
} from '../src/lib/security/apiAuth';

function runMiddleware(
  mw: (req: any, res: any, next: () => void) => void,
  req: { path?: string; originalUrl?: string; headers: Record<string, string | undefined> }
) {
  let nextCalled = false;
  let statusCode: number | null = null;
  let body: unknown = null;

  const res = {
    status(code: number) {
      statusCode = code;
      return {
        json(payload: unknown) {
          body = payload;
          return res;
        },
      };
    },
  };

  mw(req, res, () => {
    nextCalled = true;
  });

  return { nextCalled, statusCode, body };
}

test('createApiAuthMiddleware exige x-api-key quand DASHBOARD_API_KEY est défini mais laisse /health et le mode local ouverts', () => {
  const localMw = createApiAuthMiddleware(() => undefined);
  const localRes = runMiddleware(localMw, { path: '/state', headers: {} });
  assert.equal(localRes.nextCalled, true);

  const protectedMw = createApiAuthMiddleware(() => 'super-secret-dashboard-key');

  const missingKey = runMiddleware(protectedMw, { path: '/state', headers: {} });
  assert.equal(missingKey.nextCalled, false);
  assert.equal(missingKey.statusCode, 401);

  const wrongKey = runMiddleware(protectedMw, {
    path: '/config',
    headers: { 'x-api-key': 'wrong-key' },
  });
  assert.equal(wrongKey.nextCalled, false);
  assert.equal(wrongKey.statusCode, 401);

  const validKey = runMiddleware(protectedMw, {
    path: '/state',
    headers: { 'x-api-key': 'super-secret-dashboard-key' },
  });
  assert.equal(validKey.nextCalled, true);
  assert.equal(validKey.statusCode, null);

  const healthBypass = runMiddleware(protectedMw, { path: '/health', headers: {} });
  assert.equal(healthBypass.nextCalled, true);
});

test('createWebhookAuthMiddleware valide Authorization/Bearer ou x-helius-webhook-secret quand HELIUS_WEBHOOK_SECRET est défini', () => {
  const localWebhookMw = createWebhookAuthMiddleware(() => '');
  assert.equal(runMiddleware(localWebhookMw, { headers: {} }).nextCalled, true);

  const protectedWebhookMw = createWebhookAuthMiddleware(() => 'helius-shared-secret');

  const missingSecret = runMiddleware(protectedWebhookMw, { headers: {} });
  assert.equal(missingSecret.nextCalled, false);
  assert.equal(missingSecret.statusCode, 401);

  const badSecret = runMiddleware(protectedWebhookMw, {
    headers: { authorization: 'Bearer wrong' },
  });
  assert.equal(badSecret.nextCalled, false);
  assert.equal(badSecret.statusCode, 401);

  const bearerOk = runMiddleware(protectedWebhookMw, {
    headers: { authorization: 'Bearer helius-shared-secret' },
  });
  assert.equal(bearerOk.nextCalled, true);

  const rawAuthOk = runMiddleware(protectedWebhookMw, {
    headers: { authorization: 'helius-shared-secret' },
  });
  assert.equal(rawAuthOk.nextCalled, true);

  const headerOk = runMiddleware(protectedWebhookMw, {
    headers: { 'x-helius-webhook-secret': 'helius-shared-secret' },
  });
  assert.equal(headerOk.nextCalled, true);
});

test('logSecurityEnvWarnings logue un warning si les secrets ne sont pas définis', () => {
  const warnings: string[] = [];
  logSecurityEnvWarnings({}, { warn: (msg: string) => warnings.push(msg) });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /DASHBOARD_API_KEY/);
  assert.match(warnings[1], /HELIUS_WEBHOOK_SECRET/);

  const noWarnings: string[] = [];
  logSecurityEnvWarnings(
    { DASHBOARD_API_KEY: 'abc', HELIUS_WEBHOOK_SECRET: 'xyz' },
    { warn: (msg: string) => noWarnings.push(msg) }
  );
  assert.equal(noWarnings.length, 0);
});
