// api/phone-otp.ts
// Vercel Serverless Function for sending and verifying 6-digit SMS OTP codes
// when updating a user's mobile number in their profile.
// - Reuses textbee.dev SMS dispatch and Supabase Bearer auth verification from ./send-sms.ts
// - Uses stateless HMAC-SHA256 signed challenge tokens (salted OTP hash, never raw OTP)
//   so verification works across serverless cold starts and instances
// - Enforces expiry (5 min), resend cooldown (60s), attempt cap (5), and single-use replay guards

import crypto from 'node:crypto';
import { dispatchTextbeeSms, normalizeIndianPhoneNumber, verifyCallerAuth } from './send-sms';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const VERIFIED_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_BODY_BYTES = 64 * 1024;

// In-memory signing fallback when OTP_SIGNING_SECRET is not explicitly configured
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32);

// Best-effort per-instance tracking for cooldown, replay prevention, and brute-force cap
const lastSentByUserPhone = new Map<string, number>();
const consumedNonces = new Map<string, number>();
const failedAttemptsByNonce = new Map<string, number>();

export interface PhoneOtpPayload {
  action?: 'send' | 'verify';
  phoneNumber?: string;
  code?: string;
  challengeToken?: string;
}

export interface PhoneOtpResult {
  statusCode: number;
  body: {
    success: boolean;
    action?: 'send' | 'verify';
    recipient?: string;
    challengeToken?: string;
    verificationToken?: string;
    verified?: boolean;
    verifiedAt?: string;
    expiresAt?: number;
    cooldownSeconds?: number;
    remainingAttempts?: number;
    fallbackToEmail?: boolean;
    profilePersisted?: boolean;
    code?: string;
    error?: string;
  };
}

interface ChallengeClaims {
  typ: 'phone_otp';
  uid: string;
  ph: string;
  slt: string;
  exp: number;
  nnc: string;
  h: string;
}

function getSigningKey(env: Record<string, string | undefined>): string | Buffer {
  const configured = (env.OTP_SIGNING_SECRET || '').trim();
  return configured ? configured : EPHEMERAL_SIGNING_KEY;
}

function hmacHex(key: string | Buffer, data: string): string {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function pruneMaps(now: number) {
  for (const [k, ts] of lastSentByUserPhone) {
    if (now - ts > RESEND_COOLDOWN_MS * 2) lastSentByUserPhone.delete(k);
  }
  for (const [nnc, exp] of consumedNonces) {
    if (now > exp) consumedNonces.delete(nnc);
  }
  if (failedAttemptsByNonce.size > 5000) {
    failedAttemptsByNonce.clear();
  }
}

function signToken(claims: Record<string, unknown>, key: string | Buffer): string {
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sigHex = hmacHex(key, payloadB64);
  return `${payloadB64}.${sigHex}`;
}

function verifyToken<T>(token: string, key: string | Buffer): T | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigHex] = parts;
  if (!payloadB64 || !sigHex) return null;

  const expectedSig = hmacHex(key, payloadB64);
  if (!safeEqualHex(sigHex, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return parsed as T;
  } catch {
    return null;
  }
}

async function persistVerifiedPhoneServerSide(
  userId: string,
  formattedPhone: string,
  verifiedAtIso: string,
  env: Record<string, string | undefined>
): Promise<boolean> {
  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceRoleKey || !userId || userId === 'local-dev') {
    return false;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        mobile_number: formattedPhone,
        mobile_verified: true,
        mobile_verified_at: verifiedAtIso,
      }),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

function getHeaderValue(req: any, name: string): string {
  const lower = name.toLowerCase();
  if (req?.headers && typeof req.headers.get === 'function') {
    return req.headers.get(name) || req.headers.get(lower) || '';
  }
  if (req?.headers && typeof req.headers === 'object') {
    const raw = req.headers[lower] ?? req.headers[name];
    if (Array.isArray(raw)) return raw[0] || '';
    return typeof raw === 'string' ? raw : '';
  }
  return '';
}

async function getRequestBody(
  req: any
): Promise<{ payload: PhoneOtpPayload; tooLarge?: boolean; invalidJson?: boolean }> {
  if (!req) return { payload: {} };
  if (typeof req.json === 'function') {
    try {
      const contentLength = Number(getHeaderValue(req, 'content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return { payload: {}, tooLarge: true };
      }
      const rawText = typeof req.text === 'function' ? await req.text() : JSON.stringify((await req.json()) || {});
      if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
        return { payload: {}, tooLarge: true };
      }
      return { payload: rawText ? JSON.parse(rawText) : {} };
    } catch {
      return { payload: {}, invalidJson: true };
    }
  }
  if (req.body && typeof req.body === 'object') {
    return { payload: req.body };
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      return { payload: {}, tooLarge: true };
    }
    try {
      return { payload: req.body ? JSON.parse(req.body) : {} };
    } catch {
      return { payload: {}, invalidJson: true };
    }
  }
  if (typeof req.on === 'function') {
    return new Promise((resolve) => {
      let data = '';
      let byteLength = 0;
      let settled = false;
      const finish = (result: { payload: PhoneOtpPayload; tooLarge?: boolean; invalidJson?: boolean }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      req.on('data', (chunk: any) => {
        if (settled) return;
        const text = String(chunk);
        byteLength += Buffer.byteLength(text, 'utf8');
        if (byteLength > MAX_BODY_BYTES) {
          finish({ payload: {}, tooLarge: true });
          return;
        }
        data += text;
      });
      req.on('end', () => {
        if (settled) return;
        try {
          finish({ payload: data ? JSON.parse(data) : {} });
        } catch {
          finish({ payload: {}, invalidJson: true });
        }
      });
      req.on('error', () => finish({ payload: {} }));
    });
  }
  return { payload: {} };
}

function sendResponse(res: any, statusCode: number, data: unknown) {
  if (res && typeof res.status === 'function') {
    if (typeof res.setHeader === 'function') {
      res.setHeader('Content-Type', 'application/json');
    }
    return res.status(statusCode).json(data);
  }
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function handlePhoneOtp(
  payload: PhoneOtpPayload,
  userId: string,
  env: Record<string, string | undefined>
): Promise<PhoneOtpResult> {
  const now = Date.now();
  pruneMaps(now);

  const action = payload?.action;
  if (action !== 'send' && action !== 'verify') {
    return {
      statusCode: 400,
      body: {
        success: false,
        code: 'INVALID_ACTION',
        error: 'Action must be "send" or "verify".',
      },
    };
  }

  const formattedPhone = normalizeIndianPhoneNumber(payload.phoneNumber);
  if (!formattedPhone) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action,
        code: 'INVALID_PHONE_NUMBER',
        error: 'Enter a valid 10-digit Indian mobile number (+91XXXXXXXXXX).',
      },
    };
  }

  const signingKey = getSigningKey(env);

  if (action === 'send') {
    const cooldownKey = `${userId}:${formattedPhone}`;
    const lastSentAt = lastSentByUserPhone.get(cooldownKey);
    if (lastSentAt && now - lastSentAt < RESEND_COOLDOWN_MS) {
      const retryAfterSec = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - lastSentAt)) / 1000));
      return {
        statusCode: 429,
        body: {
          success: false,
          action: 'send',
          recipient: formattedPhone,
          cooldownSeconds: retryAfterSec,
          code: 'OTP_COOLDOWN',
          error: `Please wait ${retryAfterSec}s before requesting another OTP.`,
        },
      };
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const expiresAt = now + OTP_TTL_MS;
    const salt = crypto.randomBytes(16).toString('hex');
    const nonce = crypto.randomBytes(12).toString('hex');
    const otpHash = hmacHex(signingKey, `${userId}:${formattedPhone}:${otp}:${salt}:${expiresAt}`);

    const claims: ChallengeClaims = {
      typ: 'phone_otp',
      uid: userId,
      ph: formattedPhone,
      slt: salt,
      exp: expiresAt,
      nnc: nonce,
      h: otpHash,
    };
    const challengeToken = signToken(claims as unknown as Record<string, unknown>, signingKey);

    const smsResult = await dispatchTextbeeSms(
      {
        phoneNumber: formattedPhone,
        message: `PW Materials code: ${otp} (valid 5 min)`,
      },
      env.TEXTBEE_API_KEY,
      {
        deviceId: env.TEXTBEE_DEVICE_ID,
        simSlotIndex: env.TEXTBEE_SIM_SLOT_INDEX,
      }
    );

    if (!smsResult.body.success) {
      return {
        statusCode: smsResult.statusCode,
        body: {
          success: false,
          action: 'send',
          recipient: formattedPhone,
          fallbackToEmail: smsResult.body.fallbackToEmail,
          code: smsResult.body.code,
          error: smsResult.body.error || 'Could not send verification SMS. Please try again later.',
        },
      };
    }

    lastSentByUserPhone.set(cooldownKey, now);

    return {
      statusCode: 200,
      body: {
        success: true,
        action: 'send',
        recipient: formattedPhone,
        challengeToken,
        expiresAt,
        cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
      },
    };
  }

  // action === 'verify'
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';
  if (!/^\d{6}$/.test(code)) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'INVALID_OTP_FORMAT',
        error: 'Enter the 6-digit verification code sent to your phone.',
      },
    };
  }

  const challengeToken = typeof payload.challengeToken === 'string' ? payload.challengeToken.trim() : '';
  const claims = verifyToken<ChallengeClaims>(challengeToken, signingKey);
  if (!claims || claims.typ !== 'phone_otp' || !claims.nnc || !claims.h || !claims.slt || !claims.exp) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'INVALID_CHALLENGE',
        error: 'Verification session is invalid. Please request a new OTP.',
      },
    };
  }

  if (claims.uid !== userId) {
    return {
      statusCode: 403,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'USER_MISMATCH',
        error: 'This verification code belongs to a different account.',
      },
    };
  }

  if (claims.ph !== formattedPhone) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'PHONE_MISMATCH',
        error: 'Phone number changed. Please request a new OTP for this number.',
      },
    };
  }

  if (now > claims.exp) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'OTP_EXPIRED',
        error: 'Verification code has expired. Please request a new OTP.',
      },
    };
  }

  if (consumedNonces.has(claims.nnc)) {
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        code: 'OTP_ALREADY_USED',
        error: 'This verification code has already been used. Request a new OTP if needed.',
      },
    };
  }

  const priorAttempts = failedAttemptsByNonce.get(claims.nnc) || 0;
  if (priorAttempts >= MAX_VERIFY_ATTEMPTS) {
    return {
      statusCode: 429,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        remainingAttempts: 0,
        code: 'TOO_MANY_ATTEMPTS',
        error: 'Too many incorrect attempts. Please request a new OTP.',
      },
    };
  }

  const expectedHash = hmacHex(signingKey, `${userId}:${formattedPhone}:${code}:${claims.slt}:${claims.exp}`);
  if (!safeEqualHex(expectedHash, claims.h)) {
    const nextAttempts = priorAttempts + 1;
    failedAttemptsByNonce.set(claims.nnc, nextAttempts);
    const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - nextAttempts);
    return {
      statusCode: 400,
      body: {
        success: false,
        action: 'verify',
        recipient: formattedPhone,
        remainingAttempts: remaining,
        code: 'OTP_MISMATCH',
        error:
          remaining > 0
            ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
            : 'Too many incorrect attempts. Please request a new OTP.',
      },
    };
  }

  // Mark nonce consumed so the code cannot be replayed
  consumedNonces.set(claims.nnc, claims.exp);
  failedAttemptsByNonce.delete(claims.nnc);

  const verifiedAt = new Date(now).toISOString();
  const verificationToken = signToken(
    {
      typ: 'phone_verified',
      uid: userId,
      ph: formattedPhone,
      iat: now,
      exp: now + VERIFIED_TOKEN_TTL_MS,
    },
    signingKey
  );

  // If SUPABASE_SERVICE_ROLE_KEY is configured, persist verification server-side immediately
  const profilePersisted = await persistVerifiedPhoneServerSide(userId, formattedPhone, verifiedAt, env);

  return {
    statusCode: 200,
    body: {
      success: true,
      action: 'verify',
      verified: true,
      recipient: formattedPhone,
      verifiedAt,
      verificationToken,
      profilePersisted,
    },
  };
}

export default async function handler(req: any, res?: any) {
  const method = req?.method || (req instanceof Request ? req.method : 'POST');
  if (method !== 'POST') {
    return sendResponse(res, 405, {
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      error: 'Method Not Allowed. Use POST.',
    });
  }

  const authCheck = await verifyCallerAuth(req, process.env);
  if (!authCheck.ok || !authCheck.userId) {
    return sendResponse(res, 401, {
      success: false,
      code: 'UNAUTHORIZED',
      error: authCheck.error || 'Authentication required.',
    });
  }

  const { payload, tooLarge, invalidJson } = await getRequestBody(req);
  if (tooLarge) {
    return sendResponse(res, 413, {
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Request payload is too large.',
    });
  }
  if (invalidJson) {
    return sendResponse(res, 400, {
      success: false,
      code: 'INVALID_JSON',
      error: 'Invalid JSON request body.',
    });
  }

  const result = await handlePhoneOtp(payload, authCheck.userId, process.env);
  return sendResponse(res, result.statusCode, result.body);
}

/** Exported strictly for automated testing */
export function __resetPhoneOtpStateForTests() {
  lastSentByUserPhone.clear();
  consumedNonces.clear();
  failedAttemptsByNonce.clear();
}
