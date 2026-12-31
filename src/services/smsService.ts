// src/services/smsService.ts
// Client-side helper for calling the server-side /api/send-sms route (textbee.dev).
// Never holds or exposes TEXTBEE_API_KEY on the client.
// Gracefully invokes email fallback when SMS sending fails or is unconfigured.

import { supabaseService } from './supabaseClient';

export interface SendSmsOptions {
  phoneNumber: string;
  message: string;
  /** Optional email fallback executed automatically if SMS fails */
  onEmailFallback?: (smsError: string) => Promise<void> | void;
}

export interface SendSmsOutcome {
  success: boolean;
  deliveredVia: 'sms' | 'email' | 'none';
  recipient?: string;
  messageId?: string;
  smsError?: string;
  fallbackError?: string;
}

/**
 * Normalizes an Indian mobile number to E.164 format (+91XXXXXXXXXX).
 * Mirrors the server-side normalization for immediate client-side validation/display.
 */
export function normalizeIndianPhoneNumber(input: string): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[\s\-().]/g, '').trim();
  if (!cleaned) return null;

  let digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;
  if (!/^\d+$/.test(digits)) return null;

  if (digits.startsWith('0091') && digits.length === 14) {
    digits = digits.slice(4);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return null;
  }

  return `+91${digits}`;
}

export async function sendSmsWithEmailFallback({
  phoneNumber,
  message,
  onEmailFallback,
}: SendSmsOptions): Promise<SendSmsOutcome> {
  const formatted = normalizeIndianPhoneNumber(phoneNumber);
  const runFallback = async (reason: string): Promise<SendSmsOutcome> => {
    if (!onEmailFallback) {
      return { success: false, deliveredVia: 'none', recipient: formatted || undefined, smsError: reason };
    }
    try {
      await onEmailFallback(reason);
      return { success: true, deliveredVia: 'email', recipient: formatted || undefined, smsError: reason };
    } catch (fbErr: any) {
      return {
        success: false,
        deliveredVia: 'none',
        recipient: formatted || undefined,
        smsError: reason,
        fallbackError: fbErr?.message || 'Email fallback failed.',
      };
    }
  };

  if (!formatted) {
    return runFallback('Invalid Indian mobile number. Expected a valid +91XXXXXXXXXX number.');
  }

  if (!message || !message.trim()) {
    return runFallback('SMS message cannot be empty.');
  }

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    const client = supabaseService.getClient();
    if (client) {
      const { data } = await client.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
    }

    const response = await fetch('/api/send-sms', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        phoneNumber: formatted,
        message: message.trim(),
      }),
    });

    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok || !payload?.success) {
      const reason = payload?.error || `SMS request failed with status ${response.status}.`;
      console.warn('[SMS Service] Falling back to email:', reason);
      return runFallback(reason);
    }

    return {
      success: true,
      deliveredVia: 'sms',
      recipient: payload.recipient || formatted,
      messageId: payload.messageId,
    };
  } catch (err: any) {
    const reason = err?.message || 'Network error while contacting SMS endpoint.';
    console.warn('[SMS Service] Falling back to email:', reason);
    return runFallback(reason);
  }
}

export interface RequestOtpResult {
  success: boolean;
  recipient?: string;
  challengeToken?: string;
  expiresAt?: number;
  cooldownSeconds?: number;
  fallbackToEmail?: boolean;
  code?: string;
  error?: string;
}

export interface VerifyOtpResult {
  success: boolean;
  verified?: boolean;
  recipient?: string;
  verifiedAt?: string;
  verificationToken?: string;
  remainingAttempts?: number;
  profilePersisted?: boolean;
  code?: string;
  error?: string;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const client = supabaseService.getClient();
  if (client) {
    const { data } = await client.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
  }
  return headers;
}

export async function requestPhoneVerificationOtp(phoneNumber: string): Promise<RequestOtpResult> {
  const formatted = normalizeIndianPhoneNumber(phoneNumber);
  if (!formatted) {
    return {
      success: false,
      code: 'INVALID_PHONE_NUMBER',
      error: 'Enter a valid 10-digit Indian mobile number (+91XXXXXXXXXX).',
    };
  }

  try {
    const headers = await getAuthHeaders();
    const response = await fetch('/api/phone-otp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'send', phoneNumber: formatted }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      return {
        success: false,
        recipient: formatted,
        cooldownSeconds: payload?.cooldownSeconds,
        fallbackToEmail: payload?.fallbackToEmail,
        code: payload?.code,
        error: payload?.error || `Failed to send OTP (HTTP ${response.status}).`,
      };
    }
    return {
      success: true,
      recipient: payload.recipient || formatted,
      challengeToken: payload.challengeToken,
      expiresAt: payload.expiresAt,
      cooldownSeconds: payload.cooldownSeconds ?? 60,
    };
  } catch (err: any) {
    return {
      success: false,
      recipient: formatted,
      code: 'NETWORK_ERROR',
      error: err?.message || 'Network error while requesting verification code.',
    };
  }
}

export async function verifyPhoneVerificationOtp(params: {
  phoneNumber: string;
  code: string;
  challengeToken: string;
}): Promise<VerifyOtpResult> {
  const formatted = normalizeIndianPhoneNumber(params.phoneNumber);
  if (!formatted) {
    return {
      success: false,
      code: 'INVALID_PHONE_NUMBER',
      error: 'Enter a valid 10-digit Indian mobile number (+91XXXXXXXXXX).',
    };
  }

  const trimmedCode = (params.code || '').trim();
  if (!/^\d{6}$/.test(trimmedCode)) {
    return {
      success: false,
      recipient: formatted,
      code: 'INVALID_OTP_FORMAT',
      error: 'Enter the 6-digit verification code sent to your phone.',
    };
  }

  try {
    const headers = await getAuthHeaders();
    const response = await fetch('/api/phone-otp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'verify',
        phoneNumber: formatted,
        code: trimmedCode,
        challengeToken: params.challengeToken,
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success || !payload?.verified) {
      return {
        success: false,
        verified: false,
        recipient: formatted,
        remainingAttempts: payload?.remainingAttempts,
        code: payload?.code,
        error: payload?.error || `Verification failed (HTTP ${response.status}).`,
      };
    }
    return {
      success: true,
      verified: true,
      recipient: payload.recipient || formatted,
      verifiedAt: payload.verifiedAt,
      verificationToken: payload.verificationToken,
      profilePersisted: Boolean(payload.profilePersisted),
    };
  } catch (err: any) {
    return {
      success: false,
      verified: false,
      recipient: formatted,
      code: 'NETWORK_ERROR',
      error: err?.message || 'Network error while verifying code.',
    };
  }
}

