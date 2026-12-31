// tests/test-sms-gateway.ts
// Verifies textbee.dev SMS gateway integration, +91 E.164 normalization, auth guard, and fallback behavior.

import fs from 'node:fs';
import path from 'node:path';
import handler, { dispatchTextbeeSms, normalizeIndianPhoneNumber } from '../api/send-sms.ts';
import { normalizeIndianPhoneNumber as clientNormalizeIndianPhoneNumber } from '../src/services/smsService.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, details?: string) {
  if (condition) {
    console.log(`  PASS  ${label}`);
    passed++;
  } else {
    console.error(`  FAIL  ${label}${details ? ` — ${details}` : ''}`);
    failed++;
  }
}

async function run() {
  console.log('\n=== Testing textbee.dev SMS Gateway ===\n');

  // 1. Phone normalization (valid cases)
  const validCases: Array<[string, string]> = [
    ['9876543210', '+919876543210'],
    ['+91 98765-43210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['00919876543210', '+919876543210'],
    ['+91 (600) 123-4567', '+916001234567'],
  ];
  for (const [input, expected] of validCases) {
    const serverResult = normalizeIndianPhoneNumber(input);
    const clientResult = clientNormalizeIndianPhoneNumber(input);
    assert(serverResult === expected, `Server normalizes "${input}" -> "${expected}"`, `got ${serverResult}`);
    assert(clientResult === expected, `Client normalizes "${input}" -> "${expected}"`, `got ${clientResult}`);
  }

  // 2. Phone normalization (invalid cases)
  const invalidCases = ['12345', '5123456789', 'abc', '+14155551234', '', '9876543210123'];
  for (const input of invalidCases) {
    const serverResult = normalizeIndianPhoneNumber(input);
    const clientResult = clientNormalizeIndianPhoneNumber(input);
    assert(serverResult === null, `Server rejects invalid phone "${input}"`, `got ${serverResult}`);
    assert(clientResult === null, `Client rejects invalid phone "${input}"`, `got ${clientResult}`);
  }

  // 3. Mock fetch and verify exact textbee.dev request contract
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedInit = init;
      return new Response(JSON.stringify({ data: { smsBatchId: 'batch_123' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const okResult = await dispatchTextbeeSms(
      { phoneNumber: '98765 43210', message: 'Your OTP is 482910' },
      'test_api_key_placeholder'
    );
    const headers = capturedInit?.headers as Record<string, string> | undefined;
    const body = capturedInit?.body ? JSON.parse(String(capturedInit.body)) : null;

    assert(okResult.statusCode === 200 && okResult.body.success === true, 'dispatchTextbeeSms returns 200 on success');
    assert(okResult.body.recipient === '+919876543210', 'dispatchTextbeeSms returns normalized recipient');
    assert(okResult.body.messageId === 'batch_123', 'dispatchTextbeeSms extracts smsBatchId');
    assert(okResult.body.fallbackToEmail === false, 'dispatchTextbeeSms sets fallbackToEmail=false on success');
    assert(
      capturedUrl === 'https://api.textbee.dev/api/v1/gateway/send-sms',
      'Calls exact textbee.dev endpoint',
      `got ${capturedUrl}`
    );
    assert(capturedInit?.method === 'POST', 'Uses HTTP POST');
    assert(headers?.['x-api-key'] === 'test_api_key_placeholder', 'Sets x-api-key header');
    assert(headers?.['Content-Type'] === 'application/json', 'Sets Content-Type: application/json header');
    assert(
      Array.isArray(body?.recipients) && body.recipients.length === 1 && body.recipients[0] === '+919876543210',
      'Sends normalized recipient array'
    );
    assert(body?.message === 'Your OTP is 482910', 'Sends trimmed message body');
    assert(body?.deviceId === undefined && body?.simSlotIndex === undefined, 'Omits deviceId and simSlotIndex when unset');

    await dispatchTextbeeSms(
      { phoneNumber: '9876543210', message: 'Test dual SIM' },
      'test_api_key_placeholder',
      { deviceId: 'dev_abc123', simSlotIndex: '1' }
    );
    const bodyWithOpts = capturedInit?.body ? JSON.parse(String(capturedInit.body)) : null;
    assert(bodyWithOpts?.deviceId === 'dev_abc123', 'Forwards optional TEXTBEE_DEVICE_ID');
    assert(bodyWithOpts?.simSlotIndex === 1, 'Forwards optional numeric TEXTBEE_SIM_SLOT_INDEX');

    await dispatchTextbeeSms(
      { phoneNumber: '9876543210', message: 'Test invalid slot' },
      'test_api_key_placeholder',
      { simSlotIndex: '99' }
    );
    const bodyInvalidSlot = capturedInit?.body ? JSON.parse(String(capturedInit.body)) : null;
    assert(bodyInvalidSlot?.simSlotIndex === undefined, 'Ignores out-of-range simSlotIndex');

    // 4. Missing API key -> 503 with fallbackToEmail
    const missingKeyRes = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: 'Hello' }, '');
    assert(
      missingKeyRes.statusCode === 503 &&
        missingKeyRes.body.success === false &&
        missingKeyRes.body.fallbackToEmail === true &&
        missingKeyRes.body.code === 'SMS_NOT_CONFIGURED',
      'Missing API key returns 503 with fallbackToEmail=true'
    );

    // 5. Invalid phone / empty message / overly long message -> 400 with fallbackToEmail
    const badPhoneRes = await dispatchTextbeeSms({ phoneNumber: '12345', message: 'Hello' }, 'key');
    assert(
      badPhoneRes.statusCode === 400 && badPhoneRes.body.fallbackToEmail === true,
      'Invalid phone returns 400 with fallbackToEmail=true'
    );
    const emptyMsgRes = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: '   ' }, 'key');
    assert(
      emptyMsgRes.statusCode === 400 && emptyMsgRes.body.fallbackToEmail === true,
      'Empty message returns 400 with fallbackToEmail=true'
    );
    const longMsgRes = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: 'a'.repeat(1001) }, 'key');
    assert(
      longMsgRes.statusCode === 400 && longMsgRes.body.code === 'MESSAGE_TOO_LONG' && longMsgRes.body.fallbackToEmail === true,
      'Overly long message returns 400 MESSAGE_TOO_LONG with fallbackToEmail=true'
    );

    // 6. Upstream HTTP 500 -> 502 with fallbackToEmail
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: 'Gateway down' }), { status: 500 })) as typeof fetch;
    const upstreamErr = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: 'Alert' }, 'key');
    assert(
      upstreamErr.statusCode === 502 && upstreamErr.body.fallbackToEmail === true && upstreamErr.body.code === 'SMS_GATEWAY_ERROR',
      'Upstream 500 returns 502 with fallbackToEmail=true'
    );

    // 7. Network error -> 502 with fallbackToEmail
    globalThis.fetch = (async () => {
      throw new Error('Network unreachable');
    }) as typeof fetch;
    const netErr = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: 'Alert' }, 'key');
    assert(
      netErr.statusCode === 502 && netErr.body.fallbackToEmail === true && netErr.body.code === 'SMS_NETWORK_ERROR',
      'Network error returns 502 with fallbackToEmail=true'
    );

    // 8. Timeout (AbortError) -> 504 with fallbackToEmail
    globalThis.fetch = (async () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }) as typeof fetch;
    const timeoutErr = await dispatchTextbeeSms({ phoneNumber: '9876543210', message: 'Alert' }, 'key');
    assert(
      timeoutErr.statusCode === 504 && timeoutErr.body.fallbackToEmail === true && timeoutErr.body.code === 'SMS_TIMEOUT',
      'AbortError returns 504 SMS_TIMEOUT with fallbackToEmail=true'
    );

    // 9. Handler method check -> 405
    const methodRes = await handler(new Request('http://localhost/api/send-sms', { method: 'GET' }));
    assert(methodRes.status === 405, 'Handler rejects GET with 405');

    // 10. Handler oversized body -> 413
    const origSupabaseUrl = process.env.SUPABASE_URL;
    const origViteSupabaseUrl = process.env.VITE_SUPABASE_URL;
    const origSupabaseAnon = process.env.SUPABASE_ANON_KEY;
    const origViteSupabaseAnon = process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_ANON_KEY;

    try {
      const bigBody = JSON.stringify({ phoneNumber: '9876543210', message: 'x'.repeat(70 * 1024) });
      const bigRes = await handler(
        new Request('http://localhost/api/send-sms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bigBody,
        })
      );
      assert(bigRes.status === 413, 'Handler rejects oversized payload (>64KB) with 413');

      // 11. Handler auth check when Supabase env vars are configured
      process.env.SUPABASE_URL = 'https://example.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'anon_key_placeholder';
      const unauthRes = await handler(
        new Request('http://localhost/api/send-sms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: '9876543210', message: 'OTP 1234' }),
        })
      );
      assert(unauthRes.status === 401, 'Handler rejects unauthenticated request with 401 when Supabase is configured');
    } finally {
      if (origSupabaseUrl !== undefined) process.env.SUPABASE_URL = origSupabaseUrl;
      else delete process.env.SUPABASE_URL;
      if (origViteSupabaseUrl !== undefined) process.env.VITE_SUPABASE_URL = origViteSupabaseUrl;
      else delete process.env.VITE_SUPABASE_URL;
      if (origSupabaseAnon !== undefined) process.env.SUPABASE_ANON_KEY = origSupabaseAnon;
      else delete process.env.SUPABASE_ANON_KEY;
      if (origViteSupabaseAnon !== undefined) process.env.VITE_SUPABASE_ANON_KEY = origViteSupabaseAnon;
      else delete process.env.VITE_SUPABASE_ANON_KEY;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 12. Static security checks on client service & .env.example
  const clientCode = fs.readFileSync(path.resolve(process.cwd(), 'src/services/smsService.ts'), 'utf-8');
  assert(!/process\.env|import\.meta\.env|VITE_TEXTBEE/.test(clientCode), 'Client SMS helper does not read env keys');
  assert(!/api\.textbee\.dev/.test(clientCode), 'Client SMS helper routes through /api/send-sms instead of calling textbee.dev directly');
  assert(clientCode.includes("fetch('/api/send-sms'"), 'Client SMS helper calls /api/send-sms');

  const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
  assert(/^TEXTBEE_API_KEY=$/m.test(envExample), '.env.example declares TEXTBEE_API_KEY= without a value');
  assert(!/VITE_TEXTBEE/.test(envExample), '.env.example does not expose TEXTBEE_API_KEY with VITE_ prefix');

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
