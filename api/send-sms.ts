// api/send-sms.ts
// Self-contained Vercel Serverless Function for sending SMS OTPs/alerts via textbee.dev.
// - Reads TEXTBEE_API_KEY strictly from process.env (never exposed to clients)
// - Normalizes Indian phone numbers to E.164 format (+91XXXXXXXXXX)
// - Enforces authenticated caller check when Supabase env vars are configured
// - Returns structured fallbackToEmail: true on failure so email fallback stays intact

const TEXTBEE_ENDPOINT = 'https://api.textbee.dev/api/v1/gateway/send-sms';
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_MESSAGE_LENGTH = 1000;

export interface SmsSendPayload {
  phoneNumber?: string;
  to?: string;
  phone?: string;
  recipient?: string;
  message?: string;
  text?: string;
  smsText?: string;
}

export interface SmsSendResult {
  statusCode: number;
  body: {
    success: boolean;
    provider: 'textbee';
    recipient?: string;
    messageId?: string;
    fallbackToEmail: boolean;
    code?: string;
    error?: string;
  };
}

/**
 * Normalizes an Indian phone number into strict E.164 format (+91XXXXXXXXXX).
 * Returns null if the number is not a valid 10-digit Indian mobile number.
 */
export function normalizeIndianPhoneNumber(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[\s\-().]/g, '').trim();
  if (!cleaned) return null;

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) return null;

  // Strip international prefix 0091
  if (digits.startsWith('0091') && digits.length === 14) {
    digits = digits.slice(4);
  } else if (digits.startsWith('91') && digits.length === 12) {
    // Already includes India country code
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    // Leading trunk zero
    digits = digits.slice(1);
  }

  // Indian mobile numbers are 10 digits starting with 6, 7, 8, or 9
  if (!/^[6-9]\d{9}$/.test(digits)) {
    return null;
  }

  return `+91${digits}`;
}

const MAX_BODY_BYTES = 64 * 1024;

async function getRequestBody(req: any): Promise<{ payload: SmsSendPayload; tooLarge?: boolean; invalidJson?: boolean }> {
  if (!req) return { payload: {} };
  if (typeof req.json === 'function') {
    try {
      const contentLength = Number(getHeaderValue(req, 'content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return { payload: {}, tooLarge: true };
      }
      const rawText = typeof req.text === 'function' ? await req.text() : JSON.stringify((await req.json()) || {});
      if (rawText.length > MAX_BODY_BYTES) {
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
    if (req.body.length > MAX_BODY_BYTES) {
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
      const finish = (result: { payload: SmsSendPayload; tooLarge?: boolean; invalidJson?: boolean }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      req.on('data', (chunk: any) => {
        if (settled) return;
        const text = String(chunk);
        byteLength += typeof Buffer !== 'undefined' ? Buffer.byteLength(text, 'utf8') : text.length;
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

function sendResponse(res: any, statusCode: number, data: any) {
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

function cleanEnvValue(value?: string): string {
  if (!value) return '';
  return value.trim().replace(/^['"]|['"]$/g, '').trim();
}

function isPlaceholderSupabaseValue(value: string): boolean {
  const lower = value.toLowerCase();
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

function pickSupabaseEnv(...values: Array<string | undefined>): string {
  const cleaned = values.map(cleanEnvValue).filter(Boolean);
  return cleaned.find((v) => !isPlaceholderSupabaseValue(v)) || cleaned[0] || '';
}

export async function verifyCallerAuth(
  req: any,
  env: Record<string, string | undefined>
): Promise<{ ok: boolean; userId?: string; email?: string; error?: string }> {
  const supabaseUrl = pickSupabaseEnv(env.SUPABASE_URL, env.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const supabaseKey = pickSupabaseEnv(
    env.SUPABASE_ANON_KEY,
    env.VITE_SUPABASE_ANON_KEY,
    env.VITE_SUPABASE_PUBLISHABLE_KEY
  );

  // If Supabase is not configured in this environment, allow local execution without blocking
  if (!supabaseUrl || !supabaseKey) {
    return { ok: true, userId: 'local-dev' };
  }

  const authHeader = getHeaderValue(req, 'authorization');
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { ok: false, error: 'Authentication required to send SMS.' };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, error: 'Missing bearer access token.' };
  }

  let authUserUrl: string;
  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Supabase URL must start with https:// or http://.' };
    }
    authUserUrl = `${parsed.origin}/auth/v1/user`;
  } catch {
    return { ok: false, error: 'Invalid Supabase URL configured on server.' };
  }

  let lastErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10_000);
    try {
      const verifyRes = await fetch(authUserUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseKey,
        },
        signal: controller.signal,
      });
      if (!verifyRes.ok) {
        return { ok: false, error: 'Invalid or expired session token. Please sign in again.' };
      }
      let userId: string | undefined;
      let email: string | undefined;
      try {
        const userJson = await verifyRes.json();
        if (typeof userJson?.id === 'string' && userJson.id.trim()) {
          userId = userJson.id.trim();
        }
        if (typeof userJson?.email === 'string' && userJson.email.trim()) {
          email = userJson.email.trim();
        }
      } catch {
        return { ok: false, error: 'Unable to read authenticated user profile.' };
      }
      if (!userId) {
        return { ok: false, error: 'Authenticated user identifier missing.' };
      }
      return { ok: true, userId, email };
    } catch (err: any) {
      lastErr = err;
      const isAbort = err?.name === 'AbortError';
      if (attempt === 0 && !isAbort) {
        continue;
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const isTimeout = lastErr?.name === 'AbortError';
  const rawCode = String(lastErr?.cause?.code || lastErr?.code || '').trim();
  const safeCode = /^[A-Z0-9_]{2,40}$/.test(rawCode) ? rawCode : '';
  const targetHost = (() => {
    try {
      return new URL(authUserUrl).host;
    } catch {
      return 'unknown';
    }
  })();
  console.error(
    `[SMS Auth] Failed to verify session with ${targetHost}:`,
    isTimeout ? 'timeout' : `${lastErr?.name || 'Error'} ${safeCode || lastErr?.message || ''}`.trim()
  );

  return {
    ok: false,
    error: isTimeout
      ? 'Authentication verification timed out. Please try again.'
      : `Unable to reach authentication server (${targetHost}${safeCode ? `: ${safeCode}` : ''}) to verify your session.`,
  };
}

export interface TextbeeDispatchOptions {
  deviceId?: string;
  simSlotIndex?: string | number;
}

export async function dispatchTextbeeSms(
  payload: SmsSendPayload,
  apiKey: string | undefined,
  options?: TextbeeDispatchOptions
): Promise<SmsSendResult> {
  const trimmedKey = cleanEnvValue(apiKey);
  if (!trimmedKey) {
    return {
      statusCode: 503,
      body: {
        success: false,
        provider: 'textbee',
        fallbackToEmail: true,
        code: 'SMS_NOT_CONFIGURED',
        error: 'TEXTBEE_API_KEY is not configured on the server. Falling back to email.',
      },
    };
  }

  const rawPhone = payload.phoneNumber ?? payload.to ?? payload.phone ?? payload.recipient;
  const formattedPhoneNumber = normalizeIndianPhoneNumber(rawPhone);
  if (!formattedPhoneNumber) {
    return {
      statusCode: 400,
      body: {
        success: false,
        provider: 'textbee',
        fallbackToEmail: true,
        code: 'INVALID_PHONE_NUMBER',
        error: 'Invalid Indian mobile number. Provide a valid 10-digit or +91XXXXXXXXXX number.',
      },
    };
  }

  const rawMessage = payload.message ?? payload.text ?? payload.smsText;
  const smsText = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (!smsText) {
    return {
      statusCode: 400,
      body: {
        success: false,
        provider: 'textbee',
        recipient: formattedPhoneNumber,
        fallbackToEmail: true,
        code: 'INVALID_MESSAGE',
        error: 'SMS message text is required.',
      },
    };
  }

  if (smsText.length > MAX_MESSAGE_LENGTH) {
    return {
      statusCode: 400,
      body: {
        success: false,
        provider: 'textbee',
        recipient: formattedPhoneNumber,
        fallbackToEmail: true,
        code: 'MESSAGE_TOO_LONG',
        error: `SMS message exceeds the ${MAX_MESSAGE_LENGTH}-character limit.`,
      },
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const requestBody: Record<string, unknown> = {
    recipients: [formattedPhoneNumber],
    message: smsText,
  };

  const trimmedDeviceId = cleanEnvValue(options?.deviceId);
  if (trimmedDeviceId) {
    requestBody.deviceId = trimmedDeviceId;
  }

  const rawSimSlot = options?.simSlotIndex;
  if (rawSimSlot !== undefined && rawSimSlot !== null && String(rawSimSlot).trim() !== '') {
    const parsedSlot = Number(String(rawSimSlot).trim());
    if (Number.isInteger(parsedSlot) && parsedSlot >= 0 && parsedSlot <= 7) {
      requestBody.simSlotIndex = parsedSlot;
    }
  }

  try {
    const response = await fetch(TEXTBEE_ENDPOINT, {
      method: 'POST',
      headers: {
        'x-api-key': trimmedKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    const responseText = await response.text();
    let parsed: any = null;
    try {
      parsed = responseText ? JSON.parse(responseText) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const upstreamError =
        parsed?.message || parsed?.error || `textbee.dev responded with HTTP ${response.status}.`;
      console.error(`[SMS Gateway] textbee.dev HTTP ${response.status}:`, upstreamError);
      return {
        statusCode: 502,
        body: {
          success: false,
          provider: 'textbee',
          recipient: formattedPhoneNumber,
          fallbackToEmail: true,
          code: 'SMS_GATEWAY_ERROR',
          error: typeof upstreamError === 'string' ? upstreamError : 'SMS gateway rejected the request.',
        },
      };
    }

    const messageId =
      parsed?.data?.smsBatchId || parsed?.data?.id || parsed?.id || parsed?.smsBatchId || undefined;

    return {
      statusCode: 200,
      body: {
        success: true,
        provider: 'textbee',
        recipient: formattedPhoneNumber,
        messageId: messageId ? String(messageId) : undefined,
        fallbackToEmail: false,
      },
    };
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    console.error('[SMS Gateway] textbee.dev request failed:', isTimeout ? 'timeout' : err?.message);
    return {
      statusCode: isTimeout ? 504 : 502,
      body: {
        success: false,
        provider: 'textbee',
        recipient: formattedPhoneNumber,
        fallbackToEmail: true,
        code: isTimeout ? 'SMS_TIMEOUT' : 'SMS_NETWORK_ERROR',
        error: isTimeout
          ? 'SMS gateway request timed out. Falling back to email.'
          : 'Failed to reach SMS gateway. Falling back to email.',
      },
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export default async function handler(req: any, res?: any) {
  const method = req?.method || (req instanceof Request ? req.method : 'POST');
  if (method !== 'POST') {
    return sendResponse(res, 405, {
      success: false,
      provider: 'textbee',
      fallbackToEmail: true,
      code: 'METHOD_NOT_ALLOWED',
      error: 'Method Not Allowed. Use POST.',
    });
  }

  const authCheck = await verifyCallerAuth(req, process.env);
  if (!authCheck.ok) {
    return sendResponse(res, 401, {
      success: false,
      provider: 'textbee',
      fallbackToEmail: true,
      code: 'UNAUTHORIZED',
      error: authCheck.error || 'Unauthorized.',
    });
  }

  const { payload, tooLarge, invalidJson } = await getRequestBody(req);
  if (tooLarge) {
    return sendResponse(res, 413, {
      success: false,
      provider: 'textbee',
      fallbackToEmail: true,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Request payload is too large.',
    });
  }
  if (invalidJson) {
    return sendResponse(res, 400, {
      success: false,
      provider: 'textbee',
      fallbackToEmail: true,
      code: 'INVALID_JSON',
      error: 'Invalid JSON request body.',
    });
  }

  const result = await dispatchTextbeeSms(payload, process.env.TEXTBEE_API_KEY, {
    deviceId: process.env.TEXTBEE_DEVICE_ID,
    simSlotIndex: process.env.TEXTBEE_SIM_SLOT_INDEX,
  });
  return sendResponse(res, result.statusCode, result.body);
}
