import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export type AuthHeaders = Record<string, string | string[] | undefined>;

export function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const expectedDigest = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function readHeaderCaseInsensitive(headers: AuthHeaders, targetName: string): string {
  const lowerTarget = targetName.toLowerCase();
  for (const [key, rawValue] of Object.entries(headers)) {
    if (key.toLowerCase() !== lowerTarget) continue;
    const first = Array.isArray(rawValue) ? rawValue[0] : rawValue;
    return typeof first === 'string' ? first.trim() : '';
  }
  return '';
}

export function extractWebhookSecretFromHeaders(headers: AuthHeaders): string {
  const directHelius = readHeaderCaseInsensitive(headers, 'x-helius-webhook-secret');
  if (directHelius) return directHelius;

  const genericWebhook = readHeaderCaseInsensitive(headers, 'x-webhook-secret');
  if (genericWebhook) return genericWebhook;

  const authorization = readHeaderCaseInsensitive(headers, 'authorization');
  if (!authorization) return '';
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  return bearerMatch ? bearerMatch[1].trim() : authorization;
}

export function createApiAuthMiddleware(getExpectedKey: () => string | undefined) {
  return (
    req: Pick<Request, 'path' | 'originalUrl' | 'headers'>,
    res: Pick<Response, 'status'>,
    next: NextFunction
  ) => {
    const pathToCheck = (req.path || req.originalUrl || '').split('?')[0];
    if (pathToCheck === '/health') {
      next();
      return;
    }

    const expected = (getExpectedKey() || '').trim();
    if (!expected) {
      next();
      return;
    }

    const provided = readHeaderCaseInsensitive(req.headers as AuthHeaders, 'x-api-key');
    if (!provided || !timingSafeSecretEqual(provided, expected)) {
      res.status(401).json({
        error: 'Accès non autorisé : header x-api-key manquant ou invalide.',
      });
      return;
    }

    next();
  };
}

export function createWebhookAuthMiddleware(getExpectedSecret: () => string | undefined) {
  return (
    req: Pick<Request, 'headers'>,
    res: Pick<Response, 'status'>,
    next: NextFunction
  ) => {
    const expected = (getExpectedSecret() || '').trim();
    if (!expected) {
      next();
      return;
    }

    const provided = extractWebhookSecretFromHeaders(req.headers as AuthHeaders);
    if (!provided || !timingSafeSecretEqual(provided, expected)) {
      res.status(401).json({
        error: 'Webhook Helius non autorisé : secret invalide ou manquant.',
      });
      return;
    }

    next();
  };
}

export function logSecurityEnvWarnings(
  env: Record<string, string | undefined> = process.env,
  logger: Pick<Console, 'warn'> = console
): void {
  if (!(env.DASHBOARD_API_KEY || '').trim()) {
    logger.warn('[Sécurité] DASHBOARD_API_KEY non défini : routes /api/* ouvertes en mode local.');
  }
  if (!(env.HELIUS_WEBHOOK_SECRET || '').trim()) {
    logger.warn(
      '[Sécurité] HELIUS_WEBHOOK_SECRET non défini : route /webhook ouverte sans vérification de secret.'
    );
  }
}
