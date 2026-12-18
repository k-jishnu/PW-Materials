// src/pages/AccessDeniedPage.tsx
//
// Access Denied / Account Suspended / Rejected Page
// Displayed when an account has been rejected or suspended by an Administrator.
//

import React from 'react';
import { ShieldX, LogOut, Mail } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

interface AccessDeniedPageProps {
  onNavigate: (route: any) => void;
  statusType?: 'REJECTED' | 'SUSPENDED';
}

export const AccessDeniedPage: React.FC<AccessDeniedPageProps> = ({ onNavigate, statusType = 'REJECTED' }) => {
  const { user, profile, signOut } = useAuth();

  const handleSignOut = async () => {
    await signOut();
    onNavigate('/login');
  };

  const isSuspended = statusType === 'SUSPENDED' || profile?.approval_status === 'SUSPENDED';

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
          textAlign: 'center',
        }}
      >
        <div
          style={{
            padding: '24px 24px 20px',
            borderBottom: '2px solid var(--color-border)',
            background: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '2px',
              backgroundColor: 'var(--accent-danger)',
              border: '2px solid var(--color-border)',
              boxShadow: 'var(--shadow-hard-xs)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ShieldX size={26} strokeWidth={2.2} color="#991B1B" />
          </div>

          <h1 style={{ fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            {isSuspended ? 'Account Access Restricted' : 'Access Request Denied'}
          </h1>

          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5, maxWidth: '400px' }}>
            {isSuspended
              ? 'Your account has been temporarily deactivated by an administrator. Please reach out to your supervisor to resolve this suspension.'
              : 'Your registration request could not be approved at this time. Access to PW Materials records and features is restricted.'}
          </p>
        </div>

        <div style={{ padding: '22px 24px 24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            style={{
              width: '100%',
              background: 'var(--bg-surface-subtle)',
              border: '2px solid var(--color-border)',
              borderRadius: '2px',
              padding: '14px 16px',
              textAlign: 'left',
              fontSize: '13px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Account:</span>
              <strong style={{ color: 'var(--text-primary)' }}>{user?.email || profile?.email || 'N/A'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Status:</span>
              <span
                style={{
                  display: 'inline-block',
                  background: 'var(--accent-danger)',
                  color: '#991B1B',
                  border: '2px solid var(--color-border)',
                  borderRadius: '2px',
                  padding: '2px 10px',
                  fontWeight: 700,
                  fontSize: '11px',
                }}
              >
                {isSuspended ? 'SUSPENDED' : 'REJECTED'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="btn btn-secondary"
            style={{ width: '100%', height: '44px', fontSize: '13px' }}
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};

