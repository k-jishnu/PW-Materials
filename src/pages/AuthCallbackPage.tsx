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

export const AuthCallbackPage: React.FC<AuthCallbackPageProps> = ({ onNavigate }) => {
  const { refreshProfile } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    async function completeAuth() {
      if (!active) return;
      await refreshProfile();
      if (!active) return;
      if (typeof window !== 'undefined' && window.opener && window.opener !== window) {
        try {
          window.opener.postMessage({ type: 'SUPABASE_AUTH_SUCCESS' }, window.location.origin);
        } catch {
          // Ignore cross-origin messaging errors
        }
        window.close();
        return;
      }
      onNavigate('/capture');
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
          const accessToken = hashParams.get('access_token');
          const refreshToken = hashParams.get('refresh_token');
          const isPopup = Boolean(window.opener && window.opener !== window);

          // If running inside the OAuth popup opened by an embedded iframe, forward the
          // auth payload back to the opener so PKCE exchange runs in the same storage partition.
          if (isPopup) {
            if (urlError) {
              const decodedError = decodeURIComponent(urlError.replace(/\+/g, ' '));
              window.opener.postMessage(
                { type: 'SUPABASE_AUTH_ERROR', error: decodedError },
                window.location.origin
              );
              window.close();
              return;
            }
            if (code) {
              window.opener.postMessage(
                { type: 'SUPABASE_AUTH_CODE', code },
                window.location.origin
              );
              window.close();
              return;
            }
            if (accessToken && refreshToken) {
              window.opener.postMessage(
                {
                  type: 'SUPABASE_AUTH_TOKENS',
                  access_token: accessToken,
                  refresh_token: refreshToken,
                },
                window.location.origin
              );
              window.close();
              return;
            }
          }

          if (urlError) {
            setErrorMsg(decodeURIComponent(urlError.replace(/\+/g, ' ')));
            return;
          }

          // Check if Supabase already established the session via detectSessionInUrl
          const { session: initialSession, error: initialError } = await authService.getSession();
          if (initialError) throw initialError;
          if (initialSession?.user) {
            await completeAuth();
            return;
          }

          // Explicitly exchange PKCE code if still present in query string (standalone tab flow)
          if (code) {
            const { session: exchangedSession, error: exchangeError } =
              await authService.exchangeCodeForSession(code);
            if (exchangeError) {
              // Supabase detectSessionInUrl may have raced and already consumed the code; re-check session
              const { session: retrySession } = await authService.getSession();
              if (retrySession?.user) {
                await completeAuth();
                return;
              }
              throw exchangeError;
            }
            if (exchangedSession?.user) {
              await completeAuth();
              return;
            }
          }
        }

        // Wait briefly for Supabase's internal URL/hash listener to finish processing
        const { data } = authService.onAuthStateChange(async (_event, session) => {
          if (session?.user && active) {
            await completeAuth();
          }
        });
        unsubscribe = () => data.subscription.unsubscribe();

        fallbackTimer = setTimeout(async () => {
          if (!active) return;
          const { session } = await authService.getSession();
          if (session?.user) {
            await completeAuth();
          } else if (active) {
            onNavigate('/login');
          }
        }, 2500);
      } catch (err: any) {
        console.error('OAuth callback error:', err);
        if (active) {
          setErrorMsg(err.message || 'Authentication callback failed.');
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

