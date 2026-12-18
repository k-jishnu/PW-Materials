// src/components/Layout/BottomNav.tsx
import React from 'react';
import { Camera, Package, DownloadCloud, Settings, Users } from 'lucide-react';
import { ActiveRoute } from '@/hooks/useAppRouter';
import { useAuth } from '@/hooks/useAuth';

interface BottomNavProps {
  currentRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  draftCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentRoute,
  onNavigate,
  draftCount,
}) => {
  const { isAdmin } = useAuth();

  return (
    <nav className="bottom-nav" aria-label="Mobile Navigation">
      {/* 1. Capture */}
      <button
        type="button"
        onClick={() => onNavigate('/capture')}
        className={`bottom-nav-item ${currentRoute === '/capture' ? 'active' : ''}`}
        aria-label="Capture"
      >
        <Camera size={17} strokeWidth={currentRoute === '/capture' ? 2.4 : 2} />
        <span>Capture</span>
      </button>

      {/* 2. Materials */}
      <button
        type="button"
        onClick={() => onNavigate('/materials')}
        className={`bottom-nav-item ${currentRoute === '/materials' ? 'active' : ''}`}
        aria-label="Materials"
      >
        <Package size={17} strokeWidth={currentRoute === '/materials' ? 2.4 : 2} />
        <span>Materials</span>
        {draftCount > 0 && (
          <span
            className="tabular-nums"
            style={{
              position: 'absolute',
              top: '4px',
              right: '6px',
              background: 'var(--accent-pink)',
              border: '1.5px solid var(--color-border)',
              color: 'var(--text-primary)',
              fontSize: '9px',
              fontWeight: 700,
              padding: '0 4px',
              borderRadius: '2px',
              lineHeight: 1.2,
            }}
          >
            {draftCount}
          </span>
        )}
      </button>

      {/* 3. Export */}
      <button
        type="button"
        onClick={() => onNavigate('/export')}
        className={`bottom-nav-item ${currentRoute === '/export' ? 'active' : ''}`}
        aria-label="Export"
      >
        <DownloadCloud size={17} strokeWidth={currentRoute === '/export' ? 2.4 : 2} />
        <span>Export</span>
      </button>

      {/* 4. Settings */}
      <button
        type="button"
        onClick={() => onNavigate('/settings')}
        className={`bottom-nav-item ${currentRoute === '/settings' ? 'active' : ''}`}
        aria-label="Settings"
      >
        <Settings size={17} strokeWidth={currentRoute === '/settings' ? 2.4 : 2} />
        <span>Settings</span>
      </button>

      {/* Admin Mobile Tab (visible to Admins) */}
      {isAdmin && (
        <button
          type="button"
          onClick={() => onNavigate('/admin/users')}
          className={`bottom-nav-item ${currentRoute === '/admin/users' ? 'active-admin' : ''}`}
          aria-label="Users"
        >
          <Users size={17} strokeWidth={currentRoute === '/admin/users' ? 2.4 : 2} />
          <span>Users</span>
        </button>
      )}
    </nav>
  );
};
