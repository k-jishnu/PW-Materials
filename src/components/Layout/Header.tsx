// src/components/Layout/Header.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  LogOut,
  User,
  ChevronDown,
} from 'lucide-react';
import { ActiveRoute } from '@/hooks/useAppRouter';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/Toast/ToastContext';
import { BentoUserAvatar } from './BentoUserAvatar';

interface HeaderProps {
  currentRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onOpenSettingsSection?: (section: 'account' | 'users') => void;
  draftCount: number;
}

export const Header: React.FC<HeaderProps> = ({
  currentRoute,
  onNavigate,
  onOpenSettingsSection,
  draftCount,
}) => {
  const { user, profile, role, isAuthenticated, isAdmin, isRootAdmin, signOut } = useAuth();
  const { showToast } = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmSignOut(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmSignOut(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const displayName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (isAuthenticated ? 'User' : 'Local User');

  const displayEmail = user?.email || profile?.email || 'Local mode';
  const avatarInitial = (displayName || displayEmail || 'U').trim().charAt(0).toUpperCase() || 'U';
  const shortHandle =
    (displayName && displayName !== 'User'
      ? displayName.trim().split(/\s+/)[0]
      : displayEmail.split('@')[0] || 'User'
    )
      .slice(0, 11)
      .toUpperCase();
  const displayRole = isAuthenticated ? (profile?.role || role || 'VIEWER') : 'LOCAL';

  const handleOpenAccount = () => {
    setMenuOpen(false);
    setConfirmSignOut(false);
    if (onOpenSettingsSection) {
      onOpenSettingsSection('account');
    } else {
      onNavigate('/settings');
    }
  };

  const handleOpenApprovals = () => {
    setMenuOpen(false);
    setConfirmSignOut(false);
    if (onOpenSettingsSection) {
      onOpenSettingsSection('users');
    } else {
      onNavigate('/admin/users');
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    setConfirmSignOut(false);
    await signOut();
    showToast('Signed out successfully.', 'info');
    onNavigate('/login');
  };

  const roleBadgeBackground = isRootAdmin
    ? 'var(--accent-pink)'
    : isAdmin
    ? 'var(--accent-lime)'
    : '#FFFFFF';

  return (
    <header className="app-header">
      <div
        style={{
          maxWidth: '1200px',
          margin: '0 auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          gap: '16px',
          minWidth: 0,
        }}
      >
        {/* Left: Rectangular PW Materials brand badge in soft lime (#D9F99D) */}
        <button
          type="button"
          onClick={() => onNavigate('/capture')}
          className="header-brand-pill"
          aria-label="PW Materials Home"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1E293B"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ flexShrink: 0 }}
          >
            <path d="M16.5 9.4 7.55 4.24a1.78 1.78 0 0 0-2.5 1.55v12.42a1.78 1.78 0 0 0 2.5 1.55L16.5 14.6a1.78 1.78 0 0 0 0-3.2z" />
            <path d="M21 7v10" />
          </svg>
          <span
            className="header-brand-text font-display"
            style={{
              fontSize: '14px',
              fontWeight: 700,
              color: 'var(--text-primary)',
              letterSpacing: '0.02em',
              whiteSpace: 'nowrap',
            }}
          >
            PW MATERIALS
          </span>
        </button>

        {/* Center (Desktop): Clean uppercase nav links */}
        <nav className="desktop-nav" aria-label="Main Navigation">
          <button
            type="button"
            onClick={() => onNavigate('/capture')}
            className={`desktop-nav-item ${currentRoute === '/capture' ? 'active' : ''}`}
          >
            <span>CAPTURE</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/materials')}
            className={`desktop-nav-item ${currentRoute === '/materials' ? 'active' : ''}`}
          >
            <span>MATERIALS</span>
            {draftCount > 0 && (
              <span
                className="tabular-nums"
                style={{
                  background: 'var(--accent-pink)',
                  border: '1.5px solid var(--color-border)',
                  color: 'var(--text-primary)',
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '0 5px',
                  borderRadius: '2px',
                  lineHeight: 1.3,
                }}
              >
                {draftCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/export')}
            className={`desktop-nav-item ${currentRoute === '/export' ? 'active' : ''}`}
          >
            <span>EXPORT</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/settings')}
            className={`desktop-nav-item ${currentRoute === '/settings' ? 'active' : ''}`}
          >
            <span>SETTINGS</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('/admin/users')}
              className={`desktop-nav-item ${currentRoute === '/admin/users' ? 'active-admin' : ''}`}
            >
              <span>USERS</span>
            </button>
          )}
        </nav>

        {/* Right: Split Bento User Emblem + Handle/Role + Lime Chevron Cap */}
        <div className="header-user-wrapper" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen((prev) => !prev);
              setConfirmSignOut(false);
            }}
            className={`header-user-trigger ${menuOpen ? 'is-open' : ''}`}
            aria-label="Account menu"
            aria-expanded={menuOpen}
          >
            <span className="header-user-main">
              <BentoUserAvatar initial={avatarInitial} role={displayRole} size={28} />
              <span className="header-user-meta">
                <span className="header-user-handle">{shortHandle}</span>
                <span className="header-user-role-pill" style={{ background: roleBadgeBackground }}>
                  {displayRole}
                </span>
              </span>
            </span>
            <span className="header-user-chevron-box">
              <ChevronDown
                size={14}
                strokeWidth={2.6}
                color="#1E293B"
                style={{
                  transform: menuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.16s ease',
                }}
              />
            </span>
          </button>

          {menuOpen && (
            <div className="header-user-dropdown" role="menu">
              <div
                className="bg-graph-paper"
                style={{
                  padding: '10px 12px',
                  borderRadius: '2px',
                  border: '2px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <BentoUserAvatar initial={avatarInitial} role={displayRole} size={38} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="font-display"
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayName}
                  </div>
                  <div
                    style={{
                      fontSize: '11px',
                      color: 'var(--text-secondary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayEmail}
                  </div>
                  <div style={{ marginTop: '5px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <span
                      className="header-user-role-pill"
                      style={{ display: 'inline-block', background: roleBadgeBackground }}
                    >
                      {displayRole}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenAccount}
                className="header-dropdown-item"
                role="menuitem"
              >
                <User size={14} strokeWidth={2.2} />
                <span>Account &amp; Profile</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={handleOpenApprovals}
                  className="header-dropdown-item"
                  style={{ background: 'var(--accent-pink-soft)' }}
                  role="menuitem"
                >
                  <Users size={14} strokeWidth={2.2} />
                  <span>User Approvals</span>
                </button>
              )}

              {isAuthenticated && !confirmSignOut && (
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(true)}
                  className="header-dropdown-item danger"
                  role="menuitem"
                >
                  <LogOut size={14} strokeWidth={2.2} />
                  <span>Sign Out</span>
                </button>
              )}

              {isAuthenticated && confirmSignOut && (
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    background: '#FEF2F2',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#991B1B' }}>
                    Are you sure you want to sign out?
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setConfirmSignOut(false)}
                      className="btn btn-secondary"
                      style={{ minHeight: '36px', height: '36px', fontSize: '11px', padding: '0 8px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="btn btn-danger"
                      style={{ minHeight: '36px', height: '36px', fontSize: '11px', padding: '0 8px' }}
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
