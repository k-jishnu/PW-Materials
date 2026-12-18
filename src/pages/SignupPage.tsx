// src/pages/SignupPage.tsx
//
// Phase 2: Registration Page
// Required fields:
// - Full name
// - Email address
// - Mobile number
// - Password
// - Confirm password
// Includes:
// - Create Account button
// - Continue with Google option
// - Link to Login
// Displays exact notification after registration:
// "Your registration has been submitted successfully. Your account is awaiting administrator approval. You will be able to access PW Materials once your account is approved."
//

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User, Phone, AlertCircle, ArrowRight, RefreshCw, CheckCircle2 } from 'lucide-react';
import { authService } from '@/services/authService';

interface SignupPageProps {
  onNavigate: (route: any) => void;
  onSuccess: () => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({ onNavigate, onSuccess }) => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleAuthUrl, setGoogleAuthUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [registrationSubmitted, setRegistrationSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!fullName.trim()) {
      setErrorMessage('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (!mobileNumber.trim()) {
      setErrorMessage('Please enter your mobile number.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter.');
      return;
    }
    if (!termsAccepted) {
      setErrorMessage('Please acknowledge the administrator approval policy.');
      return;
    }

    setIsLoading(true);
    try {
      await authService.signUpWithEmail(
        email.trim(),
        password,
        fullName.trim(),
        mobileNumber.trim()
      );
      setRegistrationSubmitted(true);
    } catch (err: any) {
      console.error('Registration failed:', err);
      const msg = err.message || 'Registration failed. Please try again.';
      if (msg.includes('already registered')) {
        setErrorMessage('This email is already registered. Please sign in or use password recovery.');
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
        setErrorMessage('Google sign-in was cancelled or access was denied (403). Please try again.');
      } else if (msg.includes('Unsupported provider') || msg.includes('provider is not enabled')) {
        setErrorMessage(
          'Google authentication is currently disabled in the Supabase project. An administrator must enable Google Provider in the Supabase Dashboard.'
        );
      } else {
        setErrorMessage(msg || 'Failed to initialize Google Sign-in.');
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
          maxWidth: '480px',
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
            Create an Account
          </h1>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '6px', marginBottom: 0 }}>
            Register to request access to PW Materials inventory and invoices.
          </p>
        </div>

        <div style={{ padding: '24px' }}>
          {/* Post-Registration Success Modal / Card */}
          {registrationSubmitted ? (
            <div
              style={{
                background: 'var(--accent-mint)',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '24px 20px',
                boxShadow: 'var(--shadow-hard-xs)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  width: '52px',
                  height: '52px',
                  borderRadius: '2px',
                  backgroundColor: '#FFFFFF',
                  border: '2px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CheckCircle2 size={28} strokeWidth={2.3} color="#15803D" />
              </div>

              <h3 style={{ fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                Registration Submitted
              </h3>

              <p style={{ fontSize: '13px', color: 'var(--text-primary)', margin: 0, lineHeight: 1.6 }}>
                Your registration has been submitted successfully. Your account is awaiting administrator approval. You will be able to access PW Materials once your account is approved.
              </p>

              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="btn btn-primary"
                style={{ marginTop: '8px', height: '42px', fontSize: '13px', width: '100%' }}
              >
                Go to Sign In
              </button>
            </div>
          ) : (
            <>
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
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                    Full Name *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Rahul Sharma"
                      className="input-base"
                      style={{
                        padding: '0 12px 0 38px',
                        fontSize: '14px',
                      }}
                    />
                    <User
                      size={16}
                      color="var(--text-secondary)"
                      style={{ position: 'absolute', left: '12px', top: '14px', pointerEvents: 'none' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                    Email Address *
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
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                    Mobile Number *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="tel"
                      required
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="e.g. +91 98765 43210"
                      className="input-base"
                      style={{
                        padding: '0 12px 0 38px',
                        fontSize: '14px',
                      }}
                    />
                    <Phone
                      size={16}
                      color="var(--text-secondary)"
                      style={{ position: 'absolute', left: '12px', top: '14px', pointerEvents: 'none' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                    Password (min. 6 characters) *
                  </label>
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

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px', color: 'var(--text-primary)' }}>
                    Confirm Password *
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="input-base"
                      style={{
                        padding: '0 12px 0 38px',
                        fontSize: '14px',
                      }}
                    />
                    <Lock
                      size={16}
                      color="var(--text-secondary)"
                      style={{ position: 'absolute', left: '12px', top: '14px', pointerEvents: 'none' }}
                    />
                  </div>
                </div>

                {/* Terms & Approval Notice */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '2px' }}>
                  <input
                    type="checkbox"
                    id="terms"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    style={{ width: '16px', height: '16px', marginTop: '3px', cursor: 'pointer', accentColor: '#1E293B' }}
                  />
                  <label htmlFor="terms" style={{ fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer', lineHeight: 1.4 }}>
                    I understand that registration requires <strong>administrator approval</strong> before application data and records can be accessed.
                  </label>
                </div>

                {/* Create Account Button */}
                <button
                  type="submit"
                  disabled={isLoading || isGoogleLoading}
                  className="btn btn-primary"
                  style={{
                    width: '100%',
                    height: '44px',
                    fontSize: '13px',
                    marginTop: '6px',
                  }}
                >
                  {isLoading ? (
                    <>
                      <RefreshCw size={16} className="spin" />
                      <span>Creating Account...</span>
                    </>
                  ) : (
                    <>
                      <span>Create Account</span>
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

              {/* Link to Login */}
              <div style={{ textAlign: 'center', marginTop: '22px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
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
                  Sign in
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
