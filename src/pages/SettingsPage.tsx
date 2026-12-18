// src/pages/SettingsPage.tsx
//
// Page 4: Settings
// Dedicated settings page organized into 7 logical sections:
// 1. Account and Profile (Edit Profile, Password Reset/Change, Sign Out, Account Deletion Request)
// 2. User Management (Admin & Root Admin Only) with pending-count yellow badge
// 3. Application Preferences
// 4. Data and Synchronization
// 5. AI Recognition Settings
// 6. Camera and Upload Preferences
// 7. About PW Materials
//

import React, { useState, useEffect } from 'react';
import {
  User,
  Sliders,
  Database,
  Sparkles,
  Camera,
  Info,
  CheckCircle2,
  HardDrive,
  ShieldCheck,
  Users,
  ChevronRight,
  ArrowLeft,
  Edit3,
  KeyRound,
  LogOut,
  Trash2,
  RefreshCw,
  Cloud,
  AlertCircle,
} from 'lucide-react';
import { GatewayConfig, SupabaseConfig } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { authService } from '@/services/authService';
import { supabaseService } from '@/services/supabaseClient';
import { preferencesService } from '@/services/preferencesService';
import { DbSyncStatus } from '@/hooks/useMaterials';
import { BentoUserAvatar } from '@/components/Layout/BentoUserAvatar';
import { useToast } from '@/components/Toast/ToastContext';
import { AdminUsersPage } from '@/pages/AdminUsersPage';
import { AppRoute } from '@/hooks/useAppRouter';

type SettingsSection = 'account' | 'users' | 'preferences' | 'data' | 'ai' | 'camera' | 'about';

interface SettingsPageProps {
  gatewayConfig: GatewayConfig;
  onSaveGatewayConfig: (cfg: Partial<GatewayConfig>) => void;
  supabaseConfig: SupabaseConfig;
  onSaveSupabaseConfig: (cfg: Partial<SupabaseConfig>) => void;
  savedMaterialsCount: number;
  dbSyncStatus?: DbSyncStatus;
  onSyncDatabase?: () => Promise<{ syncedCount: number; error?: string }>;
  onNavigate?: (route: AppRoute) => void;
  targetSection?: { section: 'account' | 'users'; nonce: number } | null;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  savedMaterialsCount,
  dbSyncStatus,
  onSyncDatabase,
  onNavigate,
  targetSection,
}) => {
  const { user, profile, isAdmin, isAuthenticated, refreshProfile, signOut } = useAuth();
  const { showToast } = useToast();

  const [activeSubTab, setActiveSubTab] = useState<SettingsSection>('account');
  const [mobileDetailOpen, setMobileDetailOpen] = useState<boolean>(false);
  const [pendingCount, setPendingCount] = useState<number>(0);

  // Edit Profile state
  const [isEditingProfile, setIsEditingProfile] = useState<boolean>(false);
  const [editFullName, setEditFullName] = useState<string>('');
  const [editMobile, setEditMobile] = useState<string>('');
  const [isSavingProfile, setIsSavingProfile] = useState<boolean>(false);

  // Change / Reset Password state
  const [isPasswordPanelOpen, setIsPasswordPanelOpen] = useState<boolean>(false);
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState<boolean>(false);

  // Sign out confirmation & Danger Zone confirmation
  const [confirmSignOut, setConfirmSignOut] = useState<boolean>(false);
  const [confirmDeletion, setConfirmDeletion] = useState<boolean>(false);
  const [isRequestingDeletion, setIsRequestingDeletion] = useState<boolean>(false);

  // Application preferences state (persisted locally + synced to Supabase)
  const initialPrefs = preferencesService.getPreferences();
  const [defaultCurrency, setDefaultCurrency] = useState<'INR (₹)' | 'USD ($)' | 'EUR (€)'>(initialPrefs.defaultCurrency);
  const [defaultUnit, setDefaultUnit] = useState<string>(initialPrefs.defaultUnit);
  const [defaultGSTRate, setDefaultGSTRate] = useState<number>(initialPrefs.defaultGSTRate);
  const [defaultProject, setDefaultProject] = useState<string>(initialPrefs.defaultProject || '');
  const [isSavedBanner, setIsSavedBanner] = useState<boolean>(false);
  const [isSavingPrefs, setIsSavingPrefs] = useState<boolean>(false);

  // Camera preferences
  const [cameraPreference, setCameraPreference] = useState<'native' | 'webcam'>(initialPrefs.cameraPreference);
  const [enableCropper, setEnableCropper] = useState<boolean>(initialPrefs.enableCropper);
  const [isManualSyncing, setIsManualSyncing] = useState<boolean>(false);
  const [liveDbStats, setLiveDbStats] = useState<{
    configured: boolean;
    connected: boolean;
    purchasesCount: number;
    materialsCount: number;
    invoicesCount: number;
    error?: string;
  } | null>(null);

  useEffect(() => {
    const unsub = preferencesService.subscribe((next) => {
      setDefaultCurrency(next.defaultCurrency);
      setDefaultUnit(next.defaultUnit);
      setDefaultGSTRate(next.defaultGSTRate);
      setDefaultProject(next.defaultProject || '');
      setCameraPreference(next.cameraPreference);
      setEnableCropper(next.enableCropper);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (activeSubTab !== 'data') return;
    let cancelled = false;
    supabaseService.getDatabaseStats().then((stats) => {
      if (!cancelled) setLiveDbStats(stats);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSubTab, dbSyncStatus?.lastSyncedAt]);

  useEffect(() => {
    if (targetSection) {
      if (targetSection.section === 'users' && !isAdmin) {
        setActiveSubTab('account');
      } else {
        setActiveSubTab(targetSection.section);
      }
      setMobileDetailOpen(true);
    }
  }, [targetSection, isAdmin]);

  useEffect(() => {
    if (!isAdmin) {
      setPendingCount(0);
      return;
    }
    let cancelled = false;
    authService
      .getAllProfiles()
      .then((list) => {
        if (!cancelled) {
          setPendingCount(list.filter((p) => p.approval_status === 'PENDING').length);
        }
      })
      .catch(() => {
        // Non-blocking badge fetch
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    setEditFullName(
      profile?.full_name ||
        user?.user_metadata?.full_name ||
        user?.user_metadata?.name ||
        ''
    );
    setEditMobile(profile?.mobile_number || user?.user_metadata?.mobile_number || '');
  }, [profile, user]);

  const handleSelectSection = (section: SettingsSection) => {
    setActiveSubTab(section);
    setMobileDetailOpen(true);
    setConfirmSignOut(false);
    setConfirmDeletion(false);
  };

  const handleSavePreferences = async () => {
    setIsSavingPrefs(true);
    try {
      const res = await preferencesService.saveAndSyncPreferences({
        defaultCurrency,
        defaultUnit,
        defaultGSTRate,
        defaultProject,
        cameraPreference,
        enableCropper,
      });
      setIsSavedBanner(true);
      showToast(
        res.cloudSynced
          ? 'Preferences saved & synced across devices!'
          : 'Preferences saved locally.',
        'success'
      );
      setTimeout(() => setIsSavedBanner(false), 2500);
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleSyncNowClick = async () => {
    if (!onSyncDatabase) return;
    setIsManualSyncing(true);
    try {
      const result = await onSyncDatabase();
      const refreshedStats = await supabaseService.getDatabaseStats();
      setLiveDbStats(refreshedStats);
      if (result.error) {
        showToast(`Sync notice: ${result.error}`, 'error');
      } else if (result.syncedCount > 0) {
        showToast(`Synced ${result.syncedCount} local record(s) to Supabase DB!`, 'success');
      } else {
        showToast('Database is up to date with your workspace.', 'success');
      }
    } finally {
      setIsManualSyncing(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFullName.trim()) {
      showToast('Full name cannot be empty.', 'error');
      return;
    }
    if (!user?.id) {
      showToast('Sign in with a cloud account to save profile edits.', 'info');
      return;
    }

    setIsSavingProfile(true);
    try {
      await authService.updateOwnProfile(user.id, {
        full_name: editFullName,
        mobile_number: editMobile,
      });
      await refreshProfile();
      setIsEditingProfile(false);
      showToast('Profile updated successfully.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update profile.', 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('Password must be at least 6 characters.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Passwords do not match.', 'error');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      await authService.updateUserPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setIsPasswordPanelOpen(false);
      showToast('Password updated successfully.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update password.', 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSendResetEmail = async () => {
    const email = user?.email || profile?.email;
    if (!email) {
      showToast('No account email available for reset.', 'error');
      return;
    }
    setIsUpdatingPassword(true);
    try {
      await authService.sendPasswordResetEmail(email);
      showToast(`Password reset link sent to ${email}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not send reset email.', 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleConfirmSignOut = async () => {
    await signOut();
    setConfirmSignOut(false);
    showToast('Signed out successfully.', 'info');
    onNavigate?.('/login');
  };

  const handleRequestDeletion = async () => {
    if (!user?.id) {
      showToast('Sign in to request account deletion.', 'info');
      return;
    }
    const email = user.email || profile?.email || 'unknown';
    setIsRequestingDeletion(true);
    try {
      await authService.requestAccountDeletion(user.id, email);
      setConfirmDeletion(false);
      showToast('Account deletion request recorded for administrator review.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Could not submit account deletion request.', 'error');
    } finally {
      setIsRequestingDeletion(false);
    }
  };

  const displayName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    (isAuthenticated ? 'Project User' : 'Local Administrator');
  const displayEmail = user?.email || profile?.email || 'local@pwmaterials.local';
  const avatarInitial = (displayName || displayEmail || 'U').trim().charAt(0).toUpperCase() || 'U';
  const assignedRole = profile?.role || (isAuthenticated ? 'VIEWER' : 'ROOT_ADMIN');
  const approvalStatus = profile?.approval_status || (isAuthenticated ? 'PENDING' : 'APPROVED');
  const authProvider = profile?.auth_provider || profile?.registration_method || (isAuthenticated ? 'email' : 'local');
  const isEmailUser = isAuthenticated && authProvider === 'email';

  const sectionLabels: Record<SettingsSection, string> = {
    account: 'Account & Profile',
    users: 'User Approvals',
    preferences: 'Application Preferences',
    data: 'Data & Synchronization',
    ai: 'AI Recognition Settings',
    camera: 'Camera & Upload',
    about: 'About PW Materials',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', minWidth: 0 }}>
      {/* Success Banner */}
      {isSavedBanner && (
        <div
          style={{
            background: 'var(--accent-mint)',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            padding: '10px 16px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: 'var(--shadow-hard-xs)',
          }}
        >
          <CheckCircle2 size={16} strokeWidth={2.5} />
          <span>Preferences saved successfully!</span>
        </div>
      )}

      {/* Settings Layout: Pink Left Menu Strip + White Right Detail View */}
      <div className={`settings-layout ${mobileDetailOpen ? 'mobile-detail-open' : ''}`}>
        {/* Left Nav Menu */}
        <div className="settings-sidebar">
          <button
            type="button"
            onClick={() => handleSelectSection('account')}
            className={`settings-nav-item ${activeSubTab === 'account' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <User size={16} strokeWidth={2.2} />
              <span>Account &amp; Profile</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          {/* Admin User Approvals Sub-Tab */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => handleSelectSection('users')}
              className={`settings-nav-item ${activeSubTab === 'users' ? 'active-admin' : ''}`}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
                <Users size={16} strokeWidth={2.2} color="#1E293B" />
                <span>User Approvals</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                {pendingCount > 0 && (
                  <span
                    className="tabular-nums"
                    style={{
                      background: 'var(--accent-lime)',
                      color: '#1E293B',
                      border: '2px solid var(--color-border)',
                      borderRadius: '2px',
                      padding: '1px 7px',
                      fontSize: '11px',
                      fontWeight: 700,
                      lineHeight: 1.4,
                    }}
                  >
                    {pendingCount}
                  </span>
                )}
                <ChevronRight size={16} className="settings-nav-chevron" />
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSelectSection('preferences')}
            className={`settings-nav-item ${activeSubTab === 'preferences' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <Sliders size={17} strokeWidth={2.2} />
              <span>Application Preferences</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('data')}
            className={`settings-nav-item ${activeSubTab === 'data' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <Database size={17} strokeWidth={2.2} />
              <span>Data &amp; Synchronization</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('ai')}
            className={`settings-nav-item ${activeSubTab === 'ai' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <Sparkles size={17} strokeWidth={2.2} />
              <span>AI Recognition Settings</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('camera')}
            className={`settings-nav-item ${activeSubTab === 'camera' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <Camera size={17} strokeWidth={2.2} />
              <span>Camera &amp; Upload</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectSection('about')}
            className={`settings-nav-item ${activeSubTab === 'about' ? 'active' : ''}`}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
              <Info size={17} strokeWidth={2.2} />
              <span>About PW Materials</span>
            </span>
            <ChevronRight size={16} className="settings-nav-chevron" />
          </button>

          {/* Quick Sign Out at Bottom of Settings Menu */}
          {isAuthenticated && (
            <div style={{ marginTop: 'auto', paddingTop: '12px', borderTop: '2px solid var(--color-border)' }}>
              {!confirmSignOut ? (
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(true)}
                  className="btn btn-danger"
                  style={{ width: '100%', minHeight: '42px', fontSize: '12px' }}
                >
                  <LogOut size={15} strokeWidth={2.3} />
                  <span>Sign Out</span>
                </button>
              ) : (
                <div
                  style={{
                    padding: '10px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    background: '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#991B1B' }}>
                    Are you sure you want to sign out?
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setConfirmSignOut(false)}
                      className="btn btn-secondary"
                      style={{ minHeight: '40px', fontSize: '11px', padding: '0 8px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmSignOut}
                      className="btn btn-danger"
                      style={{ minHeight: '40px', fontSize: '11px', padding: '0 8px' }}
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Content Section */}
        <div className="settings-detail-col">
          {/* Mobile Back Button */}
          <button
            type="button"
            onClick={() => setMobileDetailOpen(false)}
            className="settings-mobile-back"
          >
            <ArrowLeft size={16} strokeWidth={2.5} />
            <span>Back to Settings · {sectionLabels[activeSubTab]}</span>
          </button>

          {/* 1. Account & Profile */}
          {activeSubTab === 'account' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0, flex: '1 1 220px' }}>
                  <BentoUserAvatar
                    initial={avatarInitial}
                    role={assignedRole}
                    size={50}
                    isApproved={approvalStatus === 'APPROVED'}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                      {displayName}
                    </h3>
                    <span className="account-email-line" title={displayEmail}>
                      {displayEmail}
                    </span>
                    <div className="account-pill-row">
                      <span className="badge badge-warning" style={{ fontSize: '11px' }}>
                        {assignedRole}
                      </span>
                      <span
                        className={`badge ${approvalStatus === 'APPROVED' ? 'badge-success' : 'badge-neutral'}`}
                        style={{ fontSize: '11px' }}
                      >
                        {approvalStatus}
                      </span>
                    </div>
                  </div>
                </div>

                {isAuthenticated && !isEditingProfile && (
                  <button
                    type="button"
                    onClick={() => setIsEditingProfile(true)}
                    className="btn btn-secondary"
                    style={{ minHeight: '40px', fontSize: '12px', padding: '0 14px' }}
                  >
                    <Edit3 size={14} />
                    <span>Edit Profile</span>
                  </button>
                )}
              </div>

              {/* Edit Profile Inline Form */}
              {isEditingProfile ? (
                <form
                  onSubmit={handleSaveProfile}
                  style={{
                    background: 'var(--bg-surface-subtle)',
                    padding: '16px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    boxShadow: 'var(--shadow-hard-xs)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>Edit Profile Details</div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={editFullName}
                      onChange={(e) => setEditFullName(e.target.value)}
                      className="input-base"
                      placeholder="Enter your full name"
                      required
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                      Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={editMobile}
                      onChange={(e) => setEditMobile(e.target.value)}
                      className="input-base"
                      placeholder="+91 98765 43210"
                    />
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="btn btn-secondary"
                      style={{ flex: '1 1 120px', minHeight: '42px' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      className="btn btn-primary"
                      style={{ flex: '1 1 140px', minHeight: '42px' }}
                    >
                      {isSavingProfile ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              ) : (
                <div
                  style={{
                    background: 'var(--bg-surface-subtle)',
                    padding: '14px 16px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap' }}>Mobile Number</span>
                    <strong>{profile?.mobile_number || 'Not provided'}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap' }}>Assigned Role</span>
                    <strong>{assignedRole}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap' }}>Account Status</span>
                    <strong>{approvalStatus}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', borderTop: '1px solid var(--color-border-subtle)', paddingTop: '8px' }}>
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600, flexShrink: 0, whiteSpace: 'nowrap' }}>Authentication Method</span>
                    <strong style={{ textTransform: 'capitalize' }}>{authProvider}</strong>
                  </div>
                </div>
              )}

              {/* Change / Reset Password for Email Auth Users */}
              {isEmailUser && (
                <div
                  style={{
                    background: 'var(--bg-surface-subtle)',
                    padding: '14px 16px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 800 }}>Password &amp; Security</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        Update your sign-in password or request a reset link.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsPasswordPanelOpen((prev) => !prev)}
                      className="btn btn-secondary"
                      style={{ minHeight: '42px', fontSize: '13px' }}
                    >
                      <KeyRound size={15} />
                      <span>{isPasswordPanelOpen ? 'Hide' : 'Change / Reset Password'}</span>
                    </button>
                  </div>

                  {isPasswordPanelOpen && (
                    <form onSubmit={handleUpdatePassword} style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '8px', borderTop: '1px solid var(--color-border-subtle)' }}>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="input-base"
                        placeholder="New password (min 6 characters)"
                        required
                      />
                      <input
                        type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className="input-base"
                        placeholder="Confirm new password"
                        required
                      />
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="submit"
                          disabled={isUpdatingPassword}
                          className="btn btn-primary"
                          style={{ flex: '1 1 150px', minHeight: '42px', fontSize: '13px' }}
                        >
                          {isUpdatingPassword ? 'Updating...' : 'Update Password'}
                        </button>
                        <button
                          type="button"
                          disabled={isUpdatingPassword}
                          onClick={handleSendResetEmail}
                          className="btn btn-secondary"
                          style={{ flex: '1 1 150px', minHeight: '42px', fontSize: '13px' }}
                        >
                          Email Reset Link
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Prominent Full-Width Sign Out Button with Confirmation */}
              {isAuthenticated && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '4px' }}>
                  {!confirmSignOut ? (
                    <button
                      type="button"
                      onClick={() => setConfirmSignOut(true)}
                      className="btn btn-danger"
                      style={{ width: '100%', minHeight: '44px', fontSize: '14px' }}
                    >
                      <LogOut size={16} strokeWidth={2.5} />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <div
                      style={{
                        padding: '14px',
                        borderRadius: '2px',
                        border: '2px solid var(--color-border)',
                        background: 'var(--accent-danger)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#991B1B' }}>
                        Are you sure you want to sign out?
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setConfirmSignOut(false)}
                          className="btn btn-secondary"
                          style={{ minHeight: '42px', fontSize: '13px' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmSignOut}
                          className="btn btn-danger"
                          style={{ minHeight: '42px', fontSize: '13px' }}
                        >
                          Confirm Sign Out
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Danger Zone / Request Account Deletion */}
              {isAuthenticated && (
                <div style={{ paddingTop: '8px', borderTop: '1px solid var(--color-border-subtle)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {!confirmDeletion ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletion(true)}
                      style={{
                        alignSelf: 'flex-start',
                        background: 'none',
                        border: 'none',
                        padding: '6px 0',
                        minHeight: '42px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#991B1B',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      <Trash2 size={14} />
                      <span>Danger Zone · Request Account Deletion</span>
                    </button>
                  ) : (
                    <div
                      style={{
                        padding: '12px',
                        borderRadius: '2px',
                        border: '2px solid var(--color-border)',
                        background: 'var(--accent-danger)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#991B1B' }}>
                        Send an account deletion request to your workspace administrator?
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setConfirmDeletion(false)}
                          className="btn btn-secondary"
                          style={{ minHeight: '42px', fontSize: '12px', flex: '1 1 110px' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isRequestingDeletion}
                          onClick={handleRequestDeletion}
                          className="btn btn-danger"
                          style={{ minHeight: '42px', fontSize: '12px', flex: '1 1 140px' }}
                        >
                          {isRequestingDeletion ? 'Sending...' : 'Request Deletion'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 2. Admin User Management Section inside Settings */}
          {activeSubTab === 'users' && isAdmin && (
            <AdminUsersPage onPendingCountChange={setPendingCount} />
          )}

          {/* 3. Application Preferences */}
          {activeSubTab === 'preferences' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                Application Preferences
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>
                    Default Currency
                  </label>
                  <select
                    value={defaultCurrency}
                    onChange={(e) => setDefaultCurrency(e.target.value as 'INR (₹)' | 'USD ($)' | 'EUR (€)')}
                    className="input-base"
                  >
                    <option value="INR (₹)">INR (₹) - Indian Rupee</option>
                    <option value="USD ($)">USD ($) - US Dollar</option>
                    <option value="EUR (€)">EUR (€) - Euro</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>
                    Default Measurement Unit
                  </label>
                  <select
                    value={defaultUnit}
                    onChange={(e) => setDefaultUnit(e.target.value)}
                    className="input-base"
                  >
                    <option value="no's">no&apos;s (pieces / items)</option>
                    <option value="kg's">kg&apos;s (kilograms)</option>
                    <option value="bags">bags (cement / sand)</option>
                    <option value="meters">meters</option>
                    <option value="sq ft">sq ft</option>
                    <option value="litres">litres</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>
                    Standard GST Rate (%)
                  </label>
                  <select
                    value={defaultGSTRate}
                    onChange={(e) => setDefaultGSTRate(Number(e.target.value))}
                    className="input-base"
                  >
                    <option value={18}>18% (Standard Materials)</option>
                    <option value={12}>12% (Construction Supplies)</option>
                    <option value={28}>28% (Luxury / Heavy Cement)</option>
                    <option value={5}>5% (Essential Goods)</option>
                    <option value={0}>0% (Tax Exempt)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>
                    Default Project / Site Tag (Optional)
                  </label>
                  <input
                    type="text"
                    value={defaultProject}
                    onChange={(e) => setDefaultProject(e.target.value)}
                    className="input-base"
                    placeholder="e.g. Tower B Electrical, Main Site"
                  />
                </div>

                <button
                  type="button"
                  disabled={isSavingPrefs}
                  onClick={handleSavePreferences}
                  className="btn btn-primary"
                  style={{ alignSelf: 'flex-start', minHeight: '42px', padding: '0 18px', marginTop: '6px' }}
                >
                  {isSavingPrefs ? 'Saving & Syncing...' : 'Save & Sync Preferences'}
                </button>
              </div>
            </div>
          )}

          {/* 4. Data & Synchronization */}
          {activeSubTab === 'data' && (() => {
            const dbConnected = liveDbStats ? liveDbStats.connected : Boolean(dbSyncStatus?.connected);
            const dbConfigured = liveDbStats ? liveDbStats.configured : Boolean(dbSyncStatus?.configured);
            const dbPurchasesCount = liveDbStats ? liveDbStats.purchasesCount : (dbSyncStatus?.remotePurchasesCount ?? 0);
            const dbMaterialsCount = liveDbStats ? liveDbStats.materialsCount : (dbSyncStatus?.remoteMaterialsCount ?? 0);
            const syncError = dbSyncStatus?.lastError || liveDbStats?.error;
            const syncing = isManualSyncing || Boolean(dbSyncStatus?.isSyncing);

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                    Data &amp; Storage Status
                  </h3>
                  {dbConfigured && onSyncDatabase && (
                    <button
                      type="button"
                      onClick={handleSyncNowClick}
                      disabled={syncing}
                      className="btn btn-primary"
                      style={{ minHeight: '38px', fontSize: '12px', padding: '0 14px' }}
                    >
                      <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                      <span>{syncing ? 'Syncing...' : 'Sync Now to Database'}</span>
                    </button>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                  {/* Local Cache Card */}
                  <div
                    style={{
                      background: 'var(--bg-surface-subtle)',
                      padding: '16px',
                      borderRadius: '2px',
                      border: '2px solid var(--color-border)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                    }}
                  >
                    <HardDrive size={22} color="var(--text-primary)" style={{ flexShrink: 0 }} />
                    <div>
                      <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '14px' }}>
                        {savedMaterialsCount} Local Material Records
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        Offline IndexedDB &amp; Local Storage cache
                      </div>
                    </div>
                  </div>

                  {/* Cloud Supabase DB Card */}
                  <div
                    style={{
                      background: dbConnected ? '#ECFAF4' : '#FFF8DC',
                      padding: '16px',
                      borderRadius: '2px',
                      border: '2px solid var(--color-border)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                    }}
                  >
                    <Cloud size={22} color="#1E293B" style={{ flexShrink: 0 }} />
                    <div>
                      <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '14px' }}>
                        {dbConnected
                          ? `${dbPurchasesCount} DB Ledger / ${dbMaterialsCount} Catalog Rows`
                          : dbConfigured
                          ? 'Supabase Sync Pending'
                          : 'Offline Local Mode'}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {dbConnected
                          ? 'Connected & synced with Supabase PostgreSQL'
                          : dbConfigured
                          ? 'Click Sync Now to push local records to DB'
                          : 'Configure Supabase env vars to enable cloud sync'}
                      </div>
                    </div>
                  </div>
                </div>

                {syncError && (
                  <div
                    style={{
                      background: '#FEF2F2',
                      border: '2px solid var(--color-border)',
                      borderRadius: '2px',
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      fontSize: '12px',
                      color: '#991B1B',
                    }}
                  >
                    <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                    <div>
                      <strong>Database Sync Notice:</strong> {syncError}
                    </div>
                  </div>
                )}

                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Confirmed purchases and materials are saved to both your local offline cache and Supabase PostgreSQL tables (<code>purchases</code>, <code>materials</code>, <code>invoices</code>, and <code>invoice_items</code>) for real-time team synchronization.
                </div>
              </div>
            );
          })()}

          {/* 5. AI Recognition Settings */}
          {activeSubTab === 'ai' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                AI Recognition Engine
              </h3>

              <div
                style={{
                  background: 'var(--bg-surface-subtle)',
                  padding: '16px',
                  borderRadius: '2px',
                  border: '2px solid var(--color-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                  fontSize: '13px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShieldCheck size={18} color="#15803D" />
                  <strong>Self-Contained Serverless Engine:</strong> Active
                </div>
                <div><strong>Primary Model:</strong> Google Gemini 4 Hydrogen</div>
                <div><strong>Failover Fallbacks:</strong> Gemini 3.5 Flash-Lite, Gemini Flash-Lite</div>
                <div><strong>Monotonic Progress:</strong> Enabled (Real-time HTTP streaming)</div>
              </div>

              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>
                The AI engine parses material labels, brands, quantities, and GST rates directly on production without exposing API credentials.
              </p>
            </div>
          )}

          {/* 6. Camera & Upload Preferences */}
          {activeSubTab === 'camera' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                Camera &amp; Upload Preferences
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '6px' }}>
                    Camera Trigger Behavior
                  </label>
                  <select
                    value={cameraPreference}
                    onChange={(e) => setCameraPreference(e.target.value as any)}
                    className="input-base"
                  >
                    <option value="webcam">Live In-App Camera Viewfinder (Recommended)</option>
                    <option value="native">Native Device Camera App (Mobile phones)</option>
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <input
                    type="checkbox"
                    id="chk-cropper"
                    checked={enableCropper}
                    onChange={(e) => setEnableCropper(e.target.checked)}
                    style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#1E293B' }}
                  />
                  <label htmlFor="chk-cropper" style={{ fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                    Enable interactive cropping &amp; rotation before AI extraction
                  </label>
                </div>

                <button
                  type="button"
                  disabled={isSavingPrefs}
                  onClick={handleSavePreferences}
                  className="btn btn-primary"
                  style={{ alignSelf: 'flex-start', minHeight: '42px', padding: '0 18px', marginTop: '6px' }}
                >
                  {isSavingPrefs ? 'Saving & Syncing...' : 'Save Settings'}
                </button>
              </div>
            </div>
          )}

          {/* 7. About PW Materials */}
          {activeSubTab === 'about' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '2px',
                    backgroundColor: 'var(--accent-lime)',
                    border: '2px solid var(--color-border)',
                    boxShadow: 'var(--shadow-hard-xs)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1E293B" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16.5 9.4 7.55 4.24a1.78 1.78 0 0 0-2.5 1.55v12.42a1.78 1.78 0 0 0 2.5 1.55L16.5 14.6a1.78 1.78 0 0 0 0-3.2z" />
                    <path d="M21 7v10" />
                  </svg>
                </div>
                <div>
                  <h3 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                    PW Materials
                  </h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Version 2.5.0 &bull; Production Release
                  </span>
                </div>
              </div>

              <div
                style={{
                  background: 'var(--bg-surface-subtle)',
                  padding: '16px',
                  borderRadius: '2px',
                  border: '2px solid var(--color-border)',
                  fontSize: '13px',
                  lineHeight: 1.6,
                }}
              >
                PW Materials streamlines construction material tracking, receipt extraction, and project cost auditing with intelligent AI recognition and multi-format exports.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
