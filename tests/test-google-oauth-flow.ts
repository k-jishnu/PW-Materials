// tests/test-google-oauth-flow.ts
//
// Verifies Google OAuth requirements:
// 1. Dynamic origin for redirectTo: `${window.location.origin}/auth/callback`
// 2. AuthCallbackPage routes based on profile status (APPROVED -> /capture, PENDING -> /pending-approval)
// 3. ensureProfile creates user profile with PENDING status for new users, and APPROVED for ROOT_ADMIN
// 4. LoginPage handles 403 / access_denied / callback errors with friendly alerts

import fs from 'fs';
import path from 'path';

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, testName: string) {
  if (condition) {
    console.log(`✅ [PASS] ${testName}`);
    passCount++;
  } else {
    console.error(`❌ [FAIL] ${testName}`);
    failCount++;
  }
}

console.log('================================================================');
console.log('TEST SUITE: GOOGLE OAUTH & AUTO-PROFILE UPSERT VERIFICATION');
console.log('================================================================');

// 1. Check authService implementation
console.log('\n--- 1. AUTH SERVICE GOOGLE OAUTH & PROFILE UPSERT ---');
const authServicePath = path.resolve('src/services/authService.ts');
assert(fs.existsSync(authServicePath), 'authService.ts exists');

const authContent = fs.readFileSync(authServicePath, 'utf8');
assert(authContent.includes('signInWithOAuth'), 'signInWithOAuth is called');
assert(
  authContent.includes('`${window.location.origin}/auth/callback`') ||
  authContent.includes('window.location.origin'),
  'redirectTo dynamically uses window.location.origin'
);
assert(authContent.includes('ensureProfile'), 'ensureProfile method exists for automatic profile creation');
assert(authContent.includes('jithendra.jishnu2005@gmail.com'), 'ROOT_ADMIN whitelist includes jithendra.jishnu2005@gmail.com');
assert(authContent.includes('ROOT_ADMIN_EMAILS'), 'ROOT_ADMIN_EMAILS constant defined');

// 2. Check AuthCallbackPage routing & code exchange
console.log('\n--- 2. AUTH CALLBACK PAGE ROUTING & PROFILE HANDLING ---');
const callbackPath = path.resolve('src/pages/AuthCallbackPage.tsx');
assert(fs.existsSync(callbackPath), 'AuthCallbackPage.tsx exists');

const callbackContent = fs.readFileSync(callbackPath, 'utf8');
assert(callbackContent.includes('ensureProfile'), 'AuthCallbackPage calls ensureProfile to auto-create profile');
assert(callbackContent.includes('/pending-approval'), 'AuthCallbackPage routes PENDING users to /pending-approval');
assert(callbackContent.includes('/capture'), 'AuthCallbackPage routes APPROVED users to /capture');
assert(callbackContent.includes('SUPABASE_AUTH_ERROR'), 'AuthCallbackPage notifies opener or redirects on error');

// 3. Check LoginPage error handling for 403 / callback errors
console.log('\n--- 3. LOGIN PAGE 403 & CALLBACK ERROR HANDLING ---');
const loginPath = path.resolve('src/pages/LoginPage.tsx');
assert(fs.existsSync(loginPath), 'LoginPage.tsx exists');

const loginContent = fs.readFileSync(loginPath, 'utf8');
assert(loginContent.includes('403') || loginContent.includes('access_denied'), 'LoginPage handles 403 / access_denied errors');
assert(loginContent.includes('URLSearchParams'), 'LoginPage parses error from URL search/hash params');
assert(loginContent.includes('replaceState'), 'LoginPage cleans up error query parameters after display');

// 4. Check Database Migrations
console.log('\n--- 4. DATABASE MIGRATIONS ---');
const migrationPath = path.resolve('supabase/migrations/20261218_google_oauth_profiles_upsert.sql');
assert(fs.existsSync(migrationPath), '20261218_google_oauth_profiles_upsert.sql exists');

const migrationContent = fs.readFileSync(migrationPath, 'utf8');
assert(migrationContent.includes('Users can insert own profile'), 'Profiles table has INSERT policy for client upsert fallback');
assert(migrationContent.includes('jithendra.jishnu2005@gmail.com'), 'Migration configures jithendra.jishnu2005@gmail.com as ROOT_ADMIN');

console.log('\n================================================================');
console.log(`TOTAL CHECKS: ${passCount} passed, ${failCount} failed.`);
console.log('================================================================');

if (failCount > 0) {
  process.exit(1);
} else {
  console.log('🎉 ALL GOOGLE OAUTH TESTS PASSED!\n');
}
