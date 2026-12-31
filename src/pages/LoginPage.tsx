// src/pages/LoginPage.tsx
//
// Phase 2: Login Page
// PW Materials visual design: Cream background, light aqua card,
// purple primary buttons, password show/hide, remember me, Google sign-in.
//

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, AlertCircle, ArrowRight, RefreshCw } from 'lucide-react';
import { authService } from '@/services/authService';

interface LoginPageProps {
  onNavigate: (route: any) => void;
  onSuccess: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onNavigate, onSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleAuthUrl, setGoogleAuthUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Parse callback errors (e.g. 403 access_denied, OAuth errors) from URL query or hash params
  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const parseAndSetError = () => {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const rawError = searchParams.get('error') || hashParams.get('error');
      const rawDesc = searchParams.get('error_description') || hashParams.get('error_description');
      const rawCode = searchParams.get('error_code') || hashParams.get('error_code');

      if (rawError || rawDesc || rawCode) {
        let msg = rawDesc || rawError || 'Google authentication failed.';
        try {
          msg = decodeURIComponent(msg.replace(/\+/g, ' '));
        } catch {
          // Keep as is
        }

        if (
          rawError === 'access_denied' ||
          msg.includes('access_denied') ||
          msg.includes('403') ||
          rawCode === '403'
        ) {
          msg = 'Google access denied (403): In Google Cloud Console, your OAuth consent screen is currently in "Testing" mode. Switch it to "In production" (by clicking "Publish App") or add this email to "Test users" under APIs & Services > OAuth consent screen.';
        } else if (msg.toLowerCase().includes('flow state')) {
          msg = 'Your Google sign-in session expired or was already used. Please click "Continue with Google" to try again.';
        } else if (msg.includes('Unsupported provider') || msg.includes('provider is not enabled')) {
          msg = 'Google provider is not enabled in your Supabase project. Please enable Google in Supabase Dashboard > Authentication > Providers.';
        }

        setErrorMessage(msg);

        // Clean up the URL so the error isn't retained on page reload
        try {
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch {
          // Ignore
        }
      }
    };

    parseAndSetError();

    // Listen for popup auth failure messages from the OAuth popup
    const handlePopupError = (event: MessageEvent) => {
      if (
        typeof window !== 'undefined' &&
        event.origin === window.location.origin &&
        event.data?.type === 'SUPABASE_AUTH_ERROR'
      ) {
        setErrorMessage(event.data.error || 'Google sign-in was interrupted or failed.');
        setIsGoogleLoading(false);
      }
    };

    window.addEventListener('message', handlePopupError);
    return () => window.removeEventListener('message', handlePopupError);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!email.trim()) {
      setErrorMessage('Please enter your email address.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsLoading(true);
    try {
      await authService.signInWithEmail(email.trim(), password);
      onSuccess();
    } catch (err: any) {
      console.error('Sign-in failed:', err);
      const msg = err.message || 'Invalid email or password. Please try again.';
      if (msg.includes('Email not confirmed')) {
        setErrorMessage('Your email address has not been verified yet. Please check your inbox.');
      } else if (msg.includes('Invalid login credentials')) {
        setErrorMessage('Invalid email or password. Please check your credentials.');
      } else {
        setErrorMessage(msg);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setGoogleAuthUrl(null);
    setIsGoogleLoading(true);
    try {
      const result = await authService.signInWithGoogle();
      if (result?.requiresExternalTab && result.url) {
        setGoogleAuthUrl(result.url);
        setIsGoogleLoading(false);
      } else if (result?.openedInPopup) {
        setIsGoogleLoading(false);
      }
    } catch (err: any) {
      console.error('Google Sign-in failed:', err);
      const msg = err.message || '';
      if (
        msg.includes('403') ||
        msg.includes('access_denied') ||
        msg.toLowerCase().includes('denied')
      ) {
        setErrorMessage(
          'Google access denied (403): In Google Cloud Console, your OAuth consent screen is in "Testing" mode. Click "Publish App" to put it in production, or add this user to "Test users" under APIs & Services > OAuth consent screen.'
        );
      } else if (msg.toLowerCase().includes('flow state')) {
        setErrorMessage('Your Google sign-in session expired or was already used. Please click "Continue with Google" to try again.');
      } else if (msg.includes('Unsupported provider') || msg.includes('provider is not enabled')) {
        setErrorMessage(
          'Google authentication is currently disabled in the Supabase project. An administrator must enable Google Provider in the Supabase Dashboard.'
        );
      } else {
        setErrorMessage(msg || 'Failed to initialize Google Sign-in. Please try again.');
      }
      setIsGoogleLoading(false);
    }
  };

  return (
    <div
      className="bg-graph-paper"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '440px',
          padding: 0,
          background: '#FFFFFF',
          border: '2px solid var(--color-border)',
          borderRadius: '2px',
          boxShadow: '4px 4px 0 #1E293B',
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        {/* Logo & Header */}
        <div
          style={{
            textAlign: 'center',
            padding: '24px 24px 20px',
            borderBottom: '2px solid var(--color-border)',
            background: '#FFFFFF',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '2px',
              backgroundColor: '#0F172A',
              border: '2px solid var(--color-border)',
              boxShadow: 'var(--shadow-hard-xs)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '12px',
              overflow: 'hidden',
            }}
          >
            <img
              src="/assets/aistudio/pwelc_logo_d0991148.png"
              alt="PW Materials Logo"
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
          <h1 style={{ fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            Sign In to PW Materials
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '6px', marginBottom: 0 }}>
            Enter your credentials or continue with Google to access your material inventory.
          </p>
        </div>

        <div style={{ padding: '24px' }}>
          {/* Inline Error Message */}
          {errorMessage && (
            <div
              style={{
                background: 'var(--accent-danger)',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '10px 14px',
                marginBottom: '20px',
                color: '#991B1B',
                fontSize: '13px',
                fontWeight: 700,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                lineHeight: 1.4,
              }}
            >
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '1px' }} />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                Email Address
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="input-base"
                  style={{
                    padding: '0 12px 0 38px',
                    fontSize: '14px',
                  }}
                />
                <Mail
                  size={16}
                  color="var(--text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '14px', pointerEvents: 'none' }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-primary)' }}>
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => onNavigate('/forgot-password')}
                  style={{
                    background: 'none',
                    border: 'none',
                    fontSize: '12px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: 0,
                  }}
                >
                  Forgot password?
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="input-base"
                  style={{
                    padding: '0 38px 0 38px',
                    fontSize: '14px',
                  }}
                />
                <Lock
                  size={16}
                  color="var(--text-secondary)"
                  style={{ position: 'absolute', left: '12px', top: '14px', pointerEvents: 'none' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '11px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    padding: '2px',
                  }}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Remember Me */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="checkbox"
                id="rememberMe"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#1E293B' }}
              />
              <label htmlFor="rememberMe" style={{ fontSize: '13px', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}>
                Remember me on this device
              </label>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="btn btn-primary"
              style={{
                width: '100%',
                height: '44px',
                fontSize: '13px',
                marginTop: '4px',
              }}
            >
              {isLoading ? (
                <>
                  <RefreshCw size={16} className="spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight size={16} strokeWidth={2.5} />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              margin: '20px 0',
              color: 'var(--text-secondary)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <div style={{ flex: 1, height: '2px', background: 'var(--color-border-subtle)' }} />
            <span style={{ padding: '0 12px' }}>OR</span>
            <div style={{ flex: 1, height: '2px', background: 'var(--color-border-subtle)' }} />
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isLoading || isGoogleLoading}
            className="btn btn-secondary"
            style={{
              width: '100%',
              height: '44px',
              fontSize: '13px',
            }}
          >
            {isGoogleLoading ? (
              <>
                <RefreshCw size={16} className="spin" />
                <span>Connecting to Google...</span>
              </>
            ) : (
              <>
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.97 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                  />
                </svg>
                <span>Continue with Google</span>
              </>
            )}
          </button>

          {googleAuthUrl && (
            <div
              style={{
                marginTop: '12px',
                padding: '12px',
                borderRadius: '2px',
                border: '2px solid var(--color-border)',
                background: 'var(--accent-amber)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <p style={{ fontSize: '12px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.4 }}>
                Your browser blocked the sign-in pop-up. Click below to continue with Google:
              </p>
              <a
                href={googleAuthUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
                style={{
                  width: '100%',
                  height: '40px',
                  fontSize: '12px',
                  textDecoration: 'none',
                }}
              >
                Open Google Sign-In
              </a>
            </div>
          )}

          {/* Footer Link */}
          <div style={{ textAlign: 'center', marginTop: '22px', fontSize: '13px', color: 'var(--text-secondary)' }}>
            Don&apos;t have an account?{' '}
            <button
              type="button"
              onClick={() => onNavigate('/signup')}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-primary)',
                fontWeight: 700,
                cursor: 'pointer',
                textDecoration: 'underline',
                padding: 0,
              }}
            >
              Create an account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

