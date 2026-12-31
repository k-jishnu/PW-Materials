// src/pages/AuthCallbackPage.tsx
//
// Handles OAuth callback redirects (e.g. from Google or Supabase email confirmation links)
// Automatically exchanges tokens, refreshes profile, and routes to appropriate page.
//

import React, { useEffect, useState } from 'react';
import { RefreshCw, AlertCircle } from 'lucide-react';
import { authService } from '@/services/authService';
import { useAuth } from '@/hooks/useAuth';

interface AuthCallbackPageProps {
  onNavigate: (route: any) => void;
}

const dispatchedPopupPayloads = new Set<string>();

function normalizeAuthErrorMessage(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('access_denied') || lower.includes('403')) {
    return 'Google access denied (403): In Google Cloud Console, your OAuth consent screen is in "Testing" mode. Click "Publish App" to enable access for all users, or add this email under "Test users".';
  }
  if (lower.includes('invalid flow state') || lower.includes('no valid flow state') || lower.includes('flow state')) {
    return 'Your Google sign-in session expired or was already used. Please click "Continue with Google" to try again.';
  }
  return raw;
}

export const AuthCallbackPage: React.FC<AuthCallbackPageProps> = ({ onNavigate }) => {
  const { refreshProfile } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let completed = false;
    let unsubscribe: (() => void) | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    async function completeAuth(authenticatedUser?: any) {
      if (!active || completed) return;
      completed = true;
      try {
        const currentUser = authenticatedUser || (await authService.getCurrentUser());
        let profile = null;
        if (currentUser) {
          profile = await authService.ensureProfile(currentUser);
        }
        await refreshProfile();
        if (!active) return;

        const isApproved = profile?.approval_status === 'APPROVED';
        const isPending = profile?.approval_status === 'PENDING';
        const isRejected = profile?.approval_status === 'REJECTED' || profile?.approval_status === 'SUSPENDED';

        if (typeof window !== 'undefined' && window.opener && window.opener !== window) {
          try {
            window.opener.postMessage(
              {
                type: 'SUPABASE_AUTH_SUCCESS',
                approvalStatus: profile?.approval_status || 'PENDING',
                role: profile?.role || 'VIEWER',
              },
              window.location.origin
            );
          } catch {
            // Ignore cross-origin messaging errors
          }
          window.close();
          return;
        }

        if (isApproved) {
          onNavigate('/capture');
        } else if (isPending) {
          onNavigate('/pending-approval');
        } else if (isRejected) {
          onNavigate('/access-denied');
        } else {
          onNavigate('/pending-approval');
        }
      } catch (err: any) {
        console.error('Error during profile completion in callback:', err);
        if (active) {
          onNavigate('/pending-approval');
        }
      }
    }

    async function handleCallback() {
      try {
        if (typeof window !== 'undefined') {
          const searchParams = new URLSearchParams(window.location.search);
          const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          const urlError =
            searchParams.get('error_description') ||
            hashParams.get('error_description') ||
            searchParams.get('error') ||
            hashParams.get('error');
          const code = searchParams.get('code');
          const flowId = searchParams.get('sb_flow_id') || undefined;
          const accessToken = hashParams.get('access_token');
          const refreshToken = hashParams.get('refresh_token');
          const isPopup = Boolean(window.opener && window.opener !== window);

          // If running inside the OAuth popup opened by an embedded iframe, forward the
          // auth payload back to the opener ONCE so PKCE exchange runs in the same storage partition.
          if (isPopup) {
            if (urlError) {
              const decodedError = normalizeAuthErrorMessage(
                decodeURIComponent(urlError.replace(/\+/g, ' '))
              );
              const errKey = `error:${decodedError}`;
              if (!dispatchedPopupPayloads.has(errKey)) {
                dispatchedPopupPayloads.add(errKey);
                window.opener.postMessage(
                  { type: 'SUPABASE_AUTH_ERROR', error: decodedError },
                  window.location.origin
                );
              }
              window.close();
              return;
            }
            if (code) {
              const codeKey = `code:${code}`;
              if (!dispatchedPopupPayloads.has(codeKey)) {
                dispatchedPopupPayloads.add(codeKey);
                window.opener.postMessage(
                  { type: 'SUPABASE_AUTH_CODE', code, flowId },
                  window.location.origin
                );
              }
              window.close();
              return;
            }
            if (accessToken && refreshToken) {
              const tokenKey = `token:${accessToken}`;
              if (!dispatchedPopupPayloads.has(tokenKey)) {
                dispatchedPopupPayloads.add(tokenKey);
                window.opener.postMessage(
                  {
                    type: 'SUPABASE_AUTH_TOKENS',
                    access_token: accessToken,
                    refresh_token: refreshToken,
                  },
                  window.location.origin
                );
              }
              window.close();
              return;
            }
          }

          if (urlError) {
            const decodedError = normalizeAuthErrorMessage(
              decodeURIComponent(urlError.replace(/\+/g, ' '))
            );
            setErrorMsg(decodedError);
            onNavigate(`/login?error=${encodeURIComponent(decodedError)}`);
            return;
          }

          // Check if Supabase already established the session via detectSessionInUrl
          const { session: initialSession, error: initialError } = await authService.getSession();
          if (initialError) throw initialError;
          if (initialSession?.user) {
            await completeAuth(initialSession.user);
            return;
          }

          // Explicitly exchange PKCE code if still present in query string (standalone tab flow)
          // authService.exchangeCodeForSession is single-flight per code so StrictMode won't double-consume it.
          if (code) {
            const { session: exchangedSession, error: exchangeError } =
              await authService.exchangeCodeForSession(code, flowId);
            if (exchangeError) {
              // Supabase detectSessionInUrl may have raced and already consumed the code; re-check session
              const { session: retrySession } = await authService.getSession();
              if (retrySession?.user) {
                await completeAuth(retrySession.user);
                return;
              }
              throw exchangeError;
            }
            if (exchangedSession?.user) {
              try {
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete('code');
                cleanUrl.searchParams.delete('sb_flow_id');
                window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search);
              } catch {
                // Ignore
              }
              await completeAuth(exchangedSession.user);
              return;
            }
          }
        }

        // Wait briefly for Supabase's internal URL/hash listener to finish processing
        const { data } = authService.onAuthStateChange(async (_event, session) => {
          if (session?.user && active) {
            await completeAuth(session.user);
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();

        fallbackTimer = setTimeout(async () => {
          if (!active) return;
          const { session } = await authService.getSession();
          if (session?.user) {
            await completeAuth(session.user);
          } else if (active) {
            onNavigate('/login');
          }
        }, 2500);
      } catch (err: any) {
        console.error('OAuth callback error:', err);
        const msg = normalizeAuthErrorMessage(err?.message || 'Authentication callback failed.');
        if (typeof window !== 'undefined' && window.opener && window.opener !== window) {
          try {
            window.opener.postMessage(
              { type: 'SUPABASE_AUTH_ERROR', error: msg },
              window.location.origin
            );
          } catch {
            // Ignore
          }
          window.close();
          return;
        }
        if (active) {
          setErrorMsg(msg);
          onNavigate(`/login?error=${encodeURIComponent(msg)}`);
        }
      }
    }

    handleCallback();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [onNavigate, refreshProfile]);

  return (
    <div
      className="bg-graph-paper"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '400px',
          padding: '32px 24px',
          background: '#FFFFFF',
          border: '2px solid var(--color-border)',
          borderRadius: '2px',
          boxShadow: '4px 4px 0 #1E293B',
          textAlign: 'center',
        }}
      >
        {errorMsg ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '2px',
                background: 'var(--accent-danger)',
                border: '2px solid var(--color-border)',
                boxShadow: 'var(--shadow-hard-xs)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertCircle size={24} color="#991B1B" />
            </div>
            <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>Authentication Error</h2>
            <p style={{ fontSize: '13px', color: '#991B1B', margin: 0 }}>{errorMsg}</p>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="btn btn-primary"
              style={{ marginTop: '12px', height: '42px', fontSize: '13px' }}
            >
              Return to Login
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '2px',
                background: 'var(--accent-lime)',
                border: '2px solid var(--color-border)',
                boxShadow: 'var(--shadow-hard-xs)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <RefreshCw size={22} className="spin" color="#1E293B" />
            </div>
            <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>Authenticating...</h2>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>
              Verifying your security credentials. You will be redirected shortly.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

