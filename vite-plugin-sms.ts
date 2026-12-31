// vite-plugin-sms.ts
// Local development middleware for /api/send-sms so Vite dev mirrors Vercel serverless execution.
import type { Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { dispatchTextbeeSms, verifyCallerAuth } from './api/send-sms.ts';
import { handlePhoneOtp } from './api/phone-otp.ts';

const MAX_BODY_BYTES = 64 * 1024;

function parseEnvFile(filePath: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return result;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    result[key] = value;
  }
  return result;
}

function sendJson(res: any, statusCode: number, body: Record<string, unknown>) {
  if (res.writableEnded || res.headersSent) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function createProtectedJsonPostMiddleware(
  getMergedEnv: () => Record<string, string | undefined>,
  handler: (
    payload: any,
    auth: { userId: string; email?: string },
    env: Record<string, string | undefined>
  ) => Promise<{ statusCode: number; body: Record<string, unknown> }>
) {
  return async (req: any, res: any) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, {
        success: false,
        fallbackToEmail: true,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Method Not Allowed. Use POST.',
      });
      return;
    }

    const mergedEnv = getMergedEnv();
    const authCheck = await verifyCallerAuth(req, mergedEnv);
    if (!authCheck.ok || !authCheck.userId) {
      sendJson(res, 401, {
        success: false,
        fallbackToEmail: true,
        code: 'UNAUTHORIZED',
        error: authCheck.error || 'Unauthorized.',
      });
      return;
    }

    let body = '';
    let byteLength = 0;
    let aborted = false;

    req.on('data', (chunk: any) => {
      if (aborted) return;
      const text = String(chunk);
      byteLength += Buffer.byteLength(text, 'utf8');
      if (byteLength > MAX_BODY_BYTES) {
        aborted = true;
        sendJson(res, 413, {
          success: false,
          fallbackToEmail: true,
          code: 'PAYLOAD_TOO_LARGE',
          error: 'Request payload is too large.',
        });
        req.resume();
        return;
      }
      body += text;
    });

    req.on('end', async () => {
      if (aborted) return;
      let payload = {};
      try {
        payload = body ? JSON.parse(body) : {};
      } catch {
        sendJson(res, 400, {
          success: false,
          fallbackToEmail: true,
          code: 'INVALID_JSON',
          error: 'Invalid JSON request body.',
        });
        return;
      }

      try {
        const result = await handler(
          payload,
          { userId: authCheck.userId!, email: authCheck.email },
          mergedEnv
        );
        sendJson(res, result.statusCode, result.body);
      } catch {
        sendJson(res, 500, {
          success: false,
          fallbackToEmail: true,
          code: 'INTERNAL_ERROR',
          error: 'Unexpected SMS gateway error. Falling back to email.',
        });
      }
    });

    req.on('error', () => {
      if (aborted) return;
      aborted = true;
      sendJson(res, 400, {
        success: false,
        fallbackToEmail: true,
        code: 'REQUEST_ERROR',
        error: 'Failed to read SMS request body.',
      });
    });
  };
}

function isPlaceholderValue(value?: string): boolean {
  if (!value || !value.trim()) return true;
  const lower = value.trim().toLowerCase();
  return (
    lower.includes('your-project-id') ||
    lower.includes('your-project.supabase.co') ||
    lower.includes('your_project') ||
    lower.includes('your-supabase-anon') ||
    lower.includes('your_supabase_anon') ||
    lower.includes('your-anon-key') ||
    lower.includes('placeholder')
  );
}

function pickEnvValue(...candidates: Array<string | undefined>): string | undefined {
  for (const candidate of candidates) {
    if (candidate && candidate.trim() && !isPlaceholderValue(candidate)) {
      return candidate.trim().replace(/^['"]|['"]$/g, '').trim();
    }
  }
  for (const candidate of candidates) {
    if (candidate && candidate.trim()) {
      return candidate.trim().replace(/^['"]|['"]$/g, '').trim();
    }
  }
  return undefined;
}

export function smsGatewayPlugin(): Plugin {
  const getMergedEnv = (): Record<string, string | undefined> => {
    const cwd = process.cwd();
    // Parse .env and .env.local directly (just like vite.config.ts) because Vite's loadEnv
    // lets placeholder values already in process.env shadow real values in .env.local.
    const localEnv = {
      ...parseEnvFile(path.resolve(cwd, '.env')),
      ...parseEnvFile(path.resolve(cwd, '.env.local')),
    };

    const merged: Record<string, string | undefined> = {
      ...localEnv,
      ...process.env,
    };

    merged.SUPABASE_URL = pickEnvValue(process.env.SUPABASE_URL, localEnv.SUPABASE_URL);
    merged.VITE_SUPABASE_URL = pickEnvValue(process.env.VITE_SUPABASE_URL, localEnv.VITE_SUPABASE_URL);
    merged.SUPABASE_ANON_KEY = pickEnvValue(process.env.SUPABASE_ANON_KEY, localEnv.SUPABASE_ANON_KEY);
    merged.VITE_SUPABASE_ANON_KEY = pickEnvValue(
      process.env.VITE_SUPABASE_ANON_KEY,
      localEnv.VITE_SUPABASE_ANON_KEY
    );
    merged.VITE_SUPABASE_PUBLISHABLE_KEY = pickEnvValue(
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
      localEnv.VITE_SUPABASE_PUBLISHABLE_KEY
    );
    merged.TEXTBEE_API_KEY = pickEnvValue(process.env.TEXTBEE_API_KEY, localEnv.TEXTBEE_API_KEY);
    merged.TEXTBEE_DEVICE_ID = pickEnvValue(process.env.TEXTBEE_DEVICE_ID, localEnv.TEXTBEE_DEVICE_ID);
    merged.TEXTBEE_SIM_SLOT_INDEX = pickEnvValue(
      process.env.TEXTBEE_SIM_SLOT_INDEX,
      localEnv.TEXTBEE_SIM_SLOT_INDEX
    );
    merged.OTP_SIGNING_SECRET = pickEnvValue(process.env.OTP_SIGNING_SECRET, localEnv.OTP_SIGNING_SECRET);

    return merged;
  };

  return {
    name: 'vite-plugin-sms-gateway',
    configureServer(server) {
      server.middlewares.use(
        '/api/send-sms',
        createProtectedJsonPostMiddleware(getMergedEnv, async (payload, _auth, env) => {
          return dispatchTextbeeSms(payload, (env.TEXTBEE_API_KEY || '').trim(), {
            deviceId: env.TEXTBEE_DEVICE_ID,
            simSlotIndex: env.TEXTBEE_SIM_SLOT_INDEX,
          });
        })
      );

      server.middlewares.use(
        '/api/phone-otp',
        createProtectedJsonPostMiddleware(getMergedEnv, async (payload, auth, env) => {
          return handlePhoneOtp(payload, auth.userId, env);
        })
      );
    },
  };
}
