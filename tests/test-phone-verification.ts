// tests/test-phone-verification.ts
// Verifies SMS OTP phone number verification flow for user profile updates.

import fs from 'node:fs';
import path from 'node:path';
import handler, { handlePhoneOtp, __resetPhoneOtpStateForTests } from '../api/phone-otp.ts';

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
  console.log('\n=== Testing Phone Number Verification (OTP) ===\n');
  __resetPhoneOtpStateForTests();

  const originalFetch = globalThis.fetch;
  let lastSmsText = '';
  let lastSmsRecipient = '';
  const testEnv = {
    TEXTBEE_API_KEY: 'test_textbee_key',
    OTP_SIGNING_SECRET: 'test_signing_secret_for_unit_tests_only',
  };

  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('api.textbee.dev')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        lastSmsRecipient = body?.recipients?.[0] || '';
        lastSmsText = body?.message || '';
        return new Response(JSON.stringify({ data: { smsBatchId: 'otp_batch_1' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'unexpected fetch' }), { status: 500 });
    }) as typeof fetch;

    // 1. Invalid phone rejected
    const badPhone = await handlePhoneOtp({ action: 'send', phoneNumber: '12345' }, 'user-1', testEnv);
    assert(badPhone.statusCode === 400 && badPhone.body.code === 'INVALID_PHONE_NUMBER', 'Rejects invalid phone number on send');

    // 2. Missing TEXTBEE_API_KEY returns 503 honestly
    const noKey = await handlePhoneOtp(
      { action: 'send', phoneNumber: '9876543210' },
      'user-no-key',
      { OTP_SIGNING_SECRET: testEnv.OTP_SIGNING_SECRET }
    );
    assert(
      noKey.statusCode === 503 && noKey.body.success === false && !noKey.body.challengeToken,
      'Missing TEXTBEE_API_KEY fails honestly with 503 and no challenge token'
    );

    // 3. Valid send dispatches 6-digit OTP and does not leak raw OTP in response
    const sendRes = await handlePhoneOtp({ action: 'send', phoneNumber: '98765 43210' }, 'user-1', testEnv);
    const otpMatch = lastSmsText.match(/\b(\d{6})\b/);
    const sentOtp = otpMatch ? otpMatch[1] : '';

    assert(sendRes.statusCode === 200 && sendRes.body.success === true, 'Send OTP succeeds with 200');
    assert(sendRes.body.recipient === '+919876543210', 'Normalizes phone number to +919876543210');
    assert(lastSmsRecipient === '+919876543210', 'Dispatches SMS to normalized +91 number');
    assert(/^\d{6}$/.test(sentOtp), 'SMS message contains a 6-digit OTP');
    assert(
      typeof sendRes.body.challengeToken === 'string' && sendRes.body.challengeToken.includes('.'),
      'Returns signed challengeToken'
    );
    assert(
      !JSON.stringify(sendRes.body).includes(sentOtp),
      'API response does not leak the raw OTP code'
    );

    const token = sendRes.body.challengeToken!;

    // 4. Resend cooldown enforced (429)
    const cooldownRes = await handlePhoneOtp({ action: 'send', phoneNumber: '9876543210' }, 'user-1', testEnv);
    assert(
      cooldownRes.statusCode === 429 && cooldownRes.body.code === 'OTP_COOLDOWN',
      'Enforces resend cooldown with 429 OTP_COOLDOWN'
    );

    // 5. Tampered token rejected
    const tamperedRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '+919876543210', code: sentOtp, challengeToken: `${token}x` },
      'user-1',
      testEnv
    );
    assert(tamperedRes.statusCode === 400 && tamperedRes.body.code === 'INVALID_CHALLENGE', 'Rejects tampered challengeToken');

    // 6. Cross-user verification rejected
    const wrongUserRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '+919876543210', code: sentOtp, challengeToken: token },
      'user-2',
      testEnv
    );
    assert(wrongUserRes.statusCode === 403 && wrongUserRes.body.code === 'USER_MISMATCH', 'Rejects OTP verification by different user');

    // 7. Cross-phone verification rejected
    const wrongPhoneRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '+919999988888', code: sentOtp, challengeToken: token },
      'user-1',
      testEnv
    );
    assert(wrongPhoneRes.statusCode === 400 && wrongPhoneRes.body.code === 'PHONE_MISMATCH', 'Rejects OTP verification for different phone number');

    // 8. Wrong OTP rejected with remaining attempts
    const wrongCode = sentOtp === '000000' ? '111111' : '000000';
    const wrongCodeRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '+919876543210', code: wrongCode, challengeToken: token },
      'user-1',
      testEnv
    );
    assert(
      wrongCodeRes.statusCode === 400 &&
        wrongCodeRes.body.code === 'OTP_MISMATCH' &&
        wrongCodeRes.body.remainingAttempts === 4,
      'Rejects wrong OTP and decrements remaining attempts'
    );

    // 9. Correct OTP succeeds
    const verifyRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '09876543210', code: sentOtp, challengeToken: token },
      'user-1',
      testEnv
    );
    assert(
      verifyRes.statusCode === 200 &&
        verifyRes.body.success === true &&
        verifyRes.body.verified === true &&
        typeof verifyRes.body.verificationToken === 'string',
      'Verifies matching 6-digit OTP and returns verificationToken'
    );

    // 10. Replay rejected
    const replayRes = await handlePhoneOtp(
      { action: 'verify', phoneNumber: '+919876543210', code: sentOtp, challengeToken: token },
      'user-1',
      testEnv
    );
    assert(replayRes.statusCode === 400 && replayRes.body.code === 'OTP_ALREADY_USED', 'Rejects replay of already-used OTP');

    // 11. HTTP handler checks (405, 413, 401)
    const getRes = await handler(new Request('http://localhost/api/phone-otp', { method: 'GET' }));
    assert(getRes.status === 405, 'Handler rejects GET with 405');

    const origSupaUrl = process.env.SUPABASE_URL;
    const origViteSupaUrl = process.env.VITE_SUPABASE_URL;
    const origSupaAnon = process.env.SUPABASE_ANON_KEY;
    const origViteSupaAnon = process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_ANON_KEY;

    try {
      const bigRes = await handler(
        new Request('http://localhost/api/phone-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'send', phoneNumber: '9876543210', padding: 'x'.repeat(70 * 1024) }),
        })
      );
      assert(bigRes.status === 413, 'Handler rejects oversized payload (>64KB) with 413');

      process.env.SUPABASE_URL = 'https://example.supabase.co';
      process.env.SUPABASE_ANON_KEY = 'anon_placeholder';
      const unauthRes = await handler(
        new Request('http://localhost/api/phone-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'send', phoneNumber: '9876543210' }),
        })
      );
      assert(unauthRes.status === 401, 'Handler rejects unauthenticated request with 401 when Supabase is configured');
    } finally {
      if (origSupaUrl !== undefined) process.env.SUPABASE_URL = origSupaUrl;
      else delete process.env.SUPABASE_URL;
      if (origViteSupaUrl !== undefined) process.env.VITE_SUPABASE_URL = origViteSupaUrl;
      else delete process.env.VITE_SUPABASE_URL;
      if (origSupaAnon !== undefined) process.env.SUPABASE_ANON_KEY = origSupaAnon;
      else delete process.env.SUPABASE_ANON_KEY;
      if (origViteSupaAnon !== undefined) process.env.VITE_SUPABASE_ANON_KEY = origViteSupaAnon;
      else delete process.env.VITE_SUPABASE_ANON_KEY;
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 12. Static wiring checks
  const settingsCode = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/SettingsPage.tsx'), 'utf-8');
  assert(settingsCode.includes('requestPhoneVerificationOtp'), 'SettingsPage calls requestPhoneVerificationOtp');
  assert(settingsCode.includes('verifyPhoneVerificationOtp'), 'SettingsPage calls verifyPhoneVerificationOtp');
  assert(settingsCode.includes('Verify Phone to Save'), 'SettingsPage gates saving until changed phone is verified');

  const migrationExists = fs.existsSync(path.resolve(process.cwd(), 'supabase/migrations/20261231_phone_verification.sql'));
  assert(migrationExists, 'SQL migration 20261231_phone_verification.sql exists');

  const vitePluginCode = fs.readFileSync(path.resolve(process.cwd(), 'vite-plugin-sms.ts'), 'utf-8');
  assert(vitePluginCode.includes("'/api/phone-otp'"), 'Vite dev middleware serves /api/phone-otp');
  assert(
    vitePluginCode.includes('parseEnvFile') && !vitePluginCode.includes('loadEnv('),
    'Vite dev middleware parses .env/.env.local directly instead of letting placeholder process.env shadow them'
  );

  // 13. Placeholder SUPABASE_URL must not override real VITE_SUPABASE_URL
  const { verifyCallerAuth } = await import('../api/send-sms.ts');
  let authTargetUrl = '';
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      authTargetUrl = String(url);
      return new Response(JSON.stringify({ id: 'real-user-id', email: 'user@example.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;
    const authRes = await verifyCallerAuth(
      new Request('http://localhost/api/phone-otp', {
        method: 'POST',
        headers: { Authorization: 'Bearer fake_test_jwt' },
      }),
      {
        SUPABASE_URL: 'https://your-project-id.supabase.co',
        VITE_SUPABASE_URL: 'https://real-project.supabase.co',
        SUPABASE_ANON_KEY: 'your-supabase-anon-key',
        VITE_SUPABASE_ANON_KEY: 'real_anon_key_value',
      }
    );
    assert(
      authRes.ok && authRes.userId === 'real-user-id' && authTargetUrl === 'https://real-project.supabase.co/auth/v1/user',
      'verifyCallerAuth prefers real VITE_SUPABASE_URL over placeholder SUPABASE_URL'
    );
  } finally {
    globalThis.fetch = prevFetch;
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
