// src/pages/AdminUsersPage.tsx
//
// Phase 4: Administrator Approval System & User Management Table
// Displayed inside Settings (and direct /admin/users route for Admin & Root Admin).
//
// Table Columns:
// - Full Name
// - Email
// - Mobile Number
// - Registration Date
// - Authentication Method (Email or Google)
// - Account Status (Pending, Approved, Rejected, Suspended)
// - Assigned Role (VIEWER, EDITOR, ADMIN, ROOT_ADMIN)
// - Actions (Approve, Reject, Suspend, Reactivate, Change Role)
// Includes confirmation modal before rejecting or suspending an account.
//

import React, { useState, useEffect, useMemo } from 'react';
import {
  Clock,
  CheckCircle2,
  Shield,
  Search,
  RefreshCw,
  AlertCircle,
  UserCheck,
  UserX,
  History,
  Mail,
  AlertTriangle,
} from 'lucide-react';
import { authService } from '@/services/authService';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/Toast/ToastContext';
import { UserProfile, UserRole, AuditLogEntry } from '@/types';

interface AdminUsersPageProps {
  onPendingCountChange?: (count: number) => void;
}

export const AdminUsersPage: React.FC<AdminUsersPageProps> = ({ onPendingCountChange }) => {
  const { isRootAdmin } = useAuth();
  const { showToast } = useToast();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);

  // Per-pending-user selected role before approval
  const [selectedRoles, setSelectedRoles] = useState<Record<string, UserRole>>({});

  // Tabs: 'pending' | 'approved' | 'rejected' | 'suspended' | 'audit'
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'rejected' | 'suspended' | 'audit'>('pending');
  const [searchQuery, setSearchQuery] = useState('');

  // Confirmation Dialog State
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmAction: () => Promise<void>;
    confirmLabel: string;
    isDestructive?: boolean;
  }>({
    isOpen: false,
    title: '',
    description: '',
    confirmAction: async () => {},
    confirmLabel: '',
  });

  const loadData = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [userList, logs] = await Promise.all([
        authService.getAllProfiles(),
        authService.getAuditLogs(),
      ]);
      setProfiles(userList);
      setAuditLogs(logs);
      const pendingCount = userList.filter((p) => p.approval_status === 'PENDING').length;
      onPendingCountChange?.(pendingCount);
    } catch (err: any) {
      console.error('Failed to load user management data:', err);
      setErrorMessage(err.message || 'Could not load user profiles from database.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showSuccessBanner = (msg: string) => {
    setActionSuccessMessage(msg);
    showToast(msg, 'success');
    setTimeout(() => setActionSuccessMessage(null), 3500);
  };

  const getPendingRole = (usr: UserProfile): UserRole => {
    if (selectedRoles[usr.id]) return selectedRoles[usr.id];
    if (usr.role && usr.role !== 'ROOT_ADMIN') return usr.role;
    return 'EDITOR';
  };

  // 1. Approve User Action
  const handleApprove = (target: UserProfile) => {
    const assignedRole = getPendingRole(target);
    if (assignedRole === 'ROOT_ADMIN' && !isRootAdmin) {
      setErrorMessage('Only ROOT_ADMIN can assign the ROOT_ADMIN role.');
      showToast('Only ROOT_ADMIN can assign the ROOT_ADMIN role.', 'error');
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: 'Approve User Registration',
      description: `Approve ${target.full_name || target.email} (${target.email}) with role ${assignedRole}?`,
      confirmLabel: 'Approve Account',
      confirmAction: async () => {
        try {
          await authService.approveUser(target.id, assignedRole);
          showSuccessBanner(`Approved ${target.full_name || target.email} as ${assignedRole}.`);
          await loadData();
        } catch (e: any) {
          const msg = e.message || 'Failed to approve user.';
          setErrorMessage(msg);
          showToast(msg, 'error');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  // 2. Reject User Action
  const handleReject = (target: UserProfile) => {
    setConfirmModal({
      isOpen: true,
      title: 'Reject Registration Request',
      description: `Are you sure you want to reject the registration request from ${target.full_name || target.email} (${target.email})? They will be unable to access PW Materials.`,
      confirmLabel: 'Reject Registration',
      isDestructive: true,
      confirmAction: async () => {
        try {
          await authService.rejectUser(target.id);
          showSuccessBanner(`Rejected registration for ${target.full_name || target.email}.`);
          await loadData();
        } catch (e: any) {
          const msg = e.message || 'Failed to reject user.';
          setErrorMessage(msg);
          showToast(msg, 'error');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  // 3. Suspend Account Action
  const handleSuspend = (target: UserProfile) => {
    setConfirmModal({
      isOpen: true,
      title: 'Suspend User Account',
      description: `Suspend ${target.full_name || target.email} (${target.email})? Their active sessions will be terminated and they will not be able to log in.`,
      confirmLabel: 'Suspend Account',
      isDestructive: true,
      confirmAction: async () => {
        try {
          await authService.setUserStatus(target.id, 'SUSPENDED');
          showSuccessBanner(`User account for ${target.full_name || target.email} has been suspended.`);
          await loadData();
        } catch (e: any) {
          const msg = e.message || 'Failed to suspend user.';
          setErrorMessage(msg);
          showToast(msg, 'error');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  // 4. Reactivate Account Action
  const handleReactivate = (target: UserProfile) => {
    setConfirmModal({
      isOpen: true,
      title: 'Reactivate User Account',
      description: `Reactivate account for ${target.full_name || target.email} (${target.email})? They will regain application access.`,
      confirmLabel: 'Reactivate Account',
      confirmAction: async () => {
        try {
          await authService.setUserStatus(target.id, 'APPROVED');
          showSuccessBanner(`User account for ${target.full_name || target.email} has been reactivated.`);
          await loadData();
        } catch (e: any) {
          const msg = e.message || 'Failed to reactivate user.';
          setErrorMessage(msg);
          showToast(msg, 'error');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  // 5. Update User Role
  const handleRoleChange = (target: UserProfile, newRole: UserRole) => {
    if (newRole === 'ROOT_ADMIN' && !isRootAdmin) {
      setErrorMessage('Only ROOT_ADMIN can assign the ROOT_ADMIN role.');
      showToast('Only ROOT_ADMIN can assign the ROOT_ADMIN role.', 'error');
      return;
    }

    setConfirmModal({
      isOpen: true,
      title: 'Change User Role',
      description: `Change role for ${target.full_name || target.email} to ${newRole}?`,
      confirmLabel: 'Update Role',
      confirmAction: async () => {
        try {
          await authService.updateUserRole(target.id, newRole);
          showSuccessBanner(`Updated ${target.full_name || target.email}'s role to ${newRole}.`);
          await loadData();
        } catch (e: any) {
          const msg = e.message || 'Failed to change role.';
          setErrorMessage(msg);
          showToast(msg, 'error');
        } finally {
          setConfirmModal((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  // Category counts
  const pendingUsers = useMemo(() => profiles.filter((p) => p.approval_status === 'PENDING'), [profiles]);
  const approvedUsers = useMemo(() => profiles.filter((p) => p.approval_status === 'APPROVED'), [profiles]);
  const rejectedUsers = useMemo(() => profiles.filter((p) => p.approval_status === 'REJECTED'), [profiles]);
  const suspendedUsers = useMemo(() => profiles.filter((p) => p.approval_status === 'SUSPENDED'), [profiles]);

  const displayedList = useMemo(() => {
    let list: UserProfile[] = [];
    if (activeTab === 'pending') list = pendingUsers;
    else if (activeTab === 'approved') list = approvedUsers;
    else if (activeTab === 'rejected') list = rejectedUsers;
    else if (activeTab === 'suspended') list = suspendedUsers;

    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(
      (p) =>
        p.full_name?.toLowerCase().includes(q) ||
        p.email?.toLowerCase().includes(q) ||
        p.mobile_number?.toLowerCase().includes(q) ||
        p.role?.toLowerCase().includes(q)
    );
  }, [activeTab, pendingUsers, approvedUsers, rejectedUsers, suspendedUsers, searchQuery]);

  const renderAuthProvider = (usr: UserProfile) => {
    if (usr.auth_provider === 'google' || usr.registration_method === 'google') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
          <span style={{ color: '#2563EB', fontWeight: 900 }}>G</span> Google
        </span>
      );
    }
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
        <Mail size={12} color="var(--text-secondary)" /> Email
      </span>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', minWidth: 0 }}>
      {/* Header Card */}
      <div
        className="card bg-graph-paper"
        style={{
          padding: '18px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '2px',
                background: 'var(--accent-lavender)',
                border: '2px solid var(--color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Shield size={17} color="#1E293B" strokeWidth={2.3} />
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              User Approvals &amp; Management
            </h2>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '6px', marginBottom: 0 }}>
            Approve registered accounts, assign role permissions, and inspect audit records.
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={isLoading}
          className="btn btn-secondary"
          style={{ minHeight: '42px', height: '42px', padding: '0 14px', fontSize: '12px' }}
        >
          <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Pending Accounts Notification Alert */}
      {pendingUsers.length > 0 && (
        <div
          style={{
            background: 'var(--accent-amber)',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            padding: '12px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            boxShadow: 'var(--shadow-hard-xs)',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Clock size={18} color="#1E293B" strokeWidth={2.3} style={{ flexShrink: 0 }} />
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {pendingUsers.length} registration {pendingUsers.length === 1 ? 'request is' : 'requests are'} awaiting administrator review.
            </span>
          </div>
          {activeTab !== 'pending' && (
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className="btn btn-primary"
              style={{ minHeight: '40px', height: '40px', fontSize: '12px', padding: '0 14px' }}
            >
              Review Requests
            </button>
          )}
        </div>
      )}

      {/* Success Notification */}
      {actionSuccessMessage && (
        <div
          style={{
            background: 'var(--accent-mint)',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            padding: '10px 14px',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: 'var(--shadow-hard-xs)',
          }}
        >
          <CheckCircle2 size={16} strokeWidth={2.5} style={{ flexShrink: 0 }} />
          <span>{actionSuccessMessage}</span>
        </div>
      )}

      {/* Error Notification */}
      {errorMessage && (
        <div
          style={{
            background: 'var(--accent-danger)',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            padding: '10px 14px',
            color: '#991B1B',
            fontSize: '13px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Navigation Filter Tabs & Search */}
      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`filter-chip ${activeTab === 'pending' ? 'active' : ''}`}
            style={{ gap: '6px' }}
          >
            <Clock size={14} />
            <span>Pending ({pendingUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('approved')}
            className={`filter-chip ${activeTab === 'approved' ? 'active' : ''}`}
            style={{ gap: '6px' }}
          >
            <UserCheck size={14} />
            <span>Approved ({approvedUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('rejected')}
            className={`filter-chip ${activeTab === 'rejected' ? 'active' : ''}`}
            style={{ gap: '6px' }}
          >
            <UserX size={14} />
            <span>Rejected ({rejectedUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('suspended')}
            className={`filter-chip ${activeTab === 'suspended' ? 'active' : ''}`}
            style={{ gap: '6px' }}
          >
            <AlertTriangle size={14} />
            <span>Suspended ({suspendedUsers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`filter-chip ${activeTab === 'audit' ? 'active' : ''}`}
            style={{ gap: '6px' }}
          >
            <History size={14} />
            <span>Audit Logs ({auditLogs.length})</span>
          </button>
        </div>

        {/* Search */}
        {activeTab !== 'audit' && (
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: '300px', minWidth: 0 }}>
            <input
              type="text"
              placeholder="Search name, email, phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="input-base"
              style={{
                width: '100%',
                height: '42px',
                padding: '0 12px 0 34px',
                fontSize: '13px',
              }}
            />
            <Search size={14} color="var(--text-secondary)" style={{ position: 'absolute', left: '11px', top: '14px' }} />
          </div>
        )}
      </div>

      {/* User Management List / Table */}
      {activeTab !== 'audit' && (
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          {displayedList.length === 0 ? (
            <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '14px' }}>
              No {activeTab} user accounts found.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="admin-desktop-table" style={{ overflowX: 'auto', width: '100%' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: 'var(--accent-lavender-soft)', borderBottom: '2px solid var(--color-border)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Full Name</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Email Address</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Mobile Number</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Signup Date</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Auth Provider</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Account Status</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700 }}>Assigned Role</th>
                      <th style={{ padding: '12px 14px', fontWeight: 700, textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedList.map((usr) => (
                      <tr
                        key={usr.id}
                        style={{
                          borderBottom: '1px solid var(--color-border-subtle)',
                          backgroundColor: usr.approval_status === 'SUSPENDED' ? '#FEF2F2' : '#FFFFFF',
                        }}
                      >
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {usr.full_name || 'Anonymous User'}
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--text-primary)' }}>
                          {usr.email}
                        </td>
                        <td className="tabular-nums" style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                          {usr.mobile_number || '—'}
                        </td>
                        <td className="tabular-nums" style={{ padding: '12px 14px', color: 'var(--text-secondary)', fontSize: '12px', whiteSpace: 'nowrap' }}>
                          {new Date(usr.created_at).toLocaleDateString()}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          {renderAuthProvider(usr)}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 8px',
                              borderRadius: '2px',
                              fontSize: '11px',
                              fontWeight: 700,
                              border: '2px solid var(--color-border)',
                              color:
                                usr.approval_status === 'APPROVED' || usr.approval_status === 'PENDING'
                                  ? 'var(--text-primary)'
                                  : '#991B1B',
                              background:
                                usr.approval_status === 'APPROVED'
                                  ? 'var(--accent-mint)'
                                  : usr.approval_status === 'PENDING'
                                  ? 'var(--accent-amber)'
                                  : 'var(--accent-danger)',
                            }}
                          >
                            {usr.approval_status}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          {usr.approval_status === 'PENDING' ? (
                            <select
                              aria-label={`Select role for ${usr.full_name || usr.email}`}
                              value={getPendingRole(usr)}
                              onChange={(e) =>
                                setSelectedRoles((prev) => ({
                                  ...prev,
                                  [usr.id]: e.target.value as UserRole,
                                }))
                              }
                              style={{
                                padding: '6px 8px',
                                borderRadius: '2px',
                                border: '2px solid var(--color-border)',
                                fontSize: '12px',
                                fontWeight: 700,
                                background: '#FFFFFF',
                              }}
                            >
                              <option value="VIEWER">VIEWER</option>
                              <option value="EDITOR">EDITOR</option>
                              <option value="ADMIN">ADMIN</option>
                              {isRootAdmin && <option value="ROOT_ADMIN">ROOT_ADMIN</option>}
                            </select>
                          ) : usr.approval_status === 'APPROVED' ? (
                            <select
                              value={usr.role}
                              disabled={usr.role === 'ROOT_ADMIN' && !isRootAdmin}
                              onChange={(e) => handleRoleChange(usr, e.target.value as UserRole)}
                              style={{
                                padding: '6px 8px',
                                borderRadius: '2px',
                                border: '2px solid var(--color-border)',
                                fontSize: '12px',
                                fontWeight: 700,
                                background: '#FFFFFF',
                              }}
                            >
                              <option value="VIEWER">VIEWER</option>
                              <option value="EDITOR">EDITOR</option>
                              <option value="ADMIN">ADMIN</option>
                              {isRootAdmin && <option value="ROOT_ADMIN">ROOT_ADMIN</option>}
                            </select>
                          ) : (
                            <span style={{ fontWeight: 700 }}>{usr.role}</span>
                          )}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {usr.approval_status === 'PENDING' && (
                            <div style={{ display: 'inline-flex', gap: '6px' }}>
                              <button
                                type="button"
                                onClick={() => handleApprove(usr)}
                                className="btn btn-primary btn-sm"
                                style={{ minHeight: '36px', fontSize: '12px', padding: '0 10px' }}
                              >
                                <UserCheck size={14} /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReject(usr)}
                                className="btn btn-danger btn-sm"
                                style={{ minHeight: '36px', fontSize: '12px', padding: '0 10px' }}
                              >
                                <UserX size={14} /> Reject
                              </button>
                            </div>
                          )}

                          {usr.approval_status === 'APPROVED' && (
                            <button
                              type="button"
                              disabled={usr.role === 'ROOT_ADMIN' && !isRootAdmin}
                              onClick={() => handleSuspend(usr)}
                              className="btn btn-danger btn-sm"
                              style={{ minHeight: '36px', fontSize: '12px' }}
                            >
                              Suspend
                            </button>
                          )}

                          {usr.approval_status === 'SUSPENDED' && (
                            <button
                              type="button"
                              onClick={() => handleReactivate(usr)}
                              className="btn btn-primary btn-sm"
                              style={{ minHeight: '36px', fontSize: '12px' }}
                            >
                              Reactivate
                            </button>
                          )}

                          {usr.approval_status === 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => handleApprove(usr)}
                              className="btn btn-secondary btn-sm"
                              style={{ minHeight: '36px', fontSize: '12px' }}
                            >
                              Re-Approve
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List (Zero horizontal overflow on 360px-430px screens) */}
              <div className="admin-mobile-cards approval-request-list">
                {displayedList.map((usr) => (
                  <div
                    key={usr.id}
                    className="approval-request-card"
                    style={{
                      background: usr.approval_status === 'SUSPENDED' ? '#FEF2F2' : '#FFFFFF',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)' }}>
                          {usr.full_name || 'Anonymous User'}
                        </div>
                        <div className="account-email-line" title={usr.email}>
                          {usr.email}
                        </div>
                      </div>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '2px',
                          fontSize: '11px',
                          fontWeight: 700,
                          border: '2px solid var(--color-border)',
                          flexShrink: 0,
                          color:
                            usr.approval_status === 'APPROVED' || usr.approval_status === 'PENDING'
                              ? 'var(--text-primary)'
                              : '#991B1B',
                          background:
                            usr.approval_status === 'APPROVED'
                              ? 'var(--accent-mint)'
                              : usr.approval_status === 'PENDING'
                              ? 'var(--accent-amber)'
                              : 'var(--accent-danger)',
                        }}
                      >
                        {usr.approval_status}
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '8px',
                        fontSize: '12px',
                        padding: '10px 12px',
                        borderRadius: '2px',
                        background: 'var(--bg-surface-subtle)',
                        border: '2px solid var(--color-border)',
                      }}
                    >
                      <div>
                        <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '11px' }}>Auth Provider</span>
                        {renderAuthProvider(usr)}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)', display: 'block', fontSize: '11px' }}>Signup Date</span>
                        <strong className="tabular-nums">{new Date(usr.created_at).toLocaleDateString()}</strong>
                      </div>
                      {usr.mobile_number && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>Mobile: </span>
                          <strong className="tabular-nums">{usr.mobile_number}</strong>
                        </div>
                      )}
                    </div>

                    {(usr.approval_status === 'PENDING' || usr.approval_status === 'APPROVED') && (
                      <div>
                        <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                          Assign Role
                        </label>
                        <select
                          value={usr.approval_status === 'PENDING' ? getPendingRole(usr) : usr.role}
                          disabled={usr.approval_status === 'APPROVED' && usr.role === 'ROOT_ADMIN' && !isRootAdmin}
                          onChange={(e) => {
                            const nextRole = e.target.value as UserRole;
                            if (usr.approval_status === 'PENDING') {
                              setSelectedRoles((prev) => ({ ...prev, [usr.id]: nextRole }));
                            } else {
                              handleRoleChange(usr, nextRole);
                            }
                          }}
                          className="input-base"
                          style={{ height: '42px', fontSize: '13px', fontWeight: 700 }}
                        >
                          <option value="VIEWER">VIEWER</option>
                          <option value="EDITOR">EDITOR</option>
                          <option value="ADMIN">ADMIN</option>
                          {isRootAdmin && <option value="ROOT_ADMIN">ROOT_ADMIN</option>}
                        </select>
                      </div>
                    )}

                    {usr.approval_status === 'PENDING' && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => handleApprove(usr)}
                          className="btn btn-primary"
                          style={{ minHeight: '42px', fontSize: '13px', padding: '0 10px' }}
                        >
                          <UserCheck size={15} /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(usr)}
                          className="btn btn-danger"
                          style={{ minHeight: '42px', fontSize: '13px', padding: '0 10px' }}
                        >
                          <UserX size={15} /> Reject
                        </button>
                      </div>
                    )}

                    {usr.approval_status === 'APPROVED' && (
                      <button
                        type="button"
                        disabled={usr.role === 'ROOT_ADMIN' && !isRootAdmin}
                        onClick={() => handleSuspend(usr)}
                        className="btn btn-danger"
                        style={{ width: '100%', minHeight: '42px', fontSize: '13px' }}
                      >
                        Suspend Account
                      </button>
                    )}

                    {usr.approval_status === 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleReactivate(usr)}
                        className="btn btn-primary"
                        style={{ width: '100%', minHeight: '42px', fontSize: '13px' }}
                      >
                        Reactivate Account
                      </button>
                    )}

                    {usr.approval_status === 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() => handleApprove(usr)}
                        className="btn btn-secondary"
                        style={{ width: '100%', minHeight: '42px', fontSize: '13px' }}
                      >
                        Re-Approve
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab 5: Audit Logs */}
      {activeTab === 'audit' && (
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          {auditLogs.length === 0 ? (
            <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              No audit log entries recorded yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', width: '100%' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ background: 'var(--accent-lavender-soft)', borderBottom: '2px solid var(--color-border)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Timestamp</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Action</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Actor</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Target</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id} style={{ borderBottom: '1px solid var(--color-border-subtle)', background: '#FFFFFF' }}>
                      <td className="tabular-nums" style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontSize: '12px', whiteSpace: 'nowrap' }}>
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            background: 'var(--bg-surface-subtle)',
                            border: '2px solid var(--color-border)',
                            borderRadius: '2px',
                            padding: '2px 8px',
                            fontWeight: 700,
                            fontSize: '11px',
                          }}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700 }}>
                        {log.actor_email || 'System'}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)', fontSize: '12px' }}>
                        {log.target_type}: {log.target_id?.slice(0, 8)}...
                      </td>
                      <td style={{ padding: '12px 16px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {log.details ? JSON.stringify(log.details) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog Modal */}
      {confirmModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.45)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 200,
            padding: '16px',
          }}
        >
          <div
            className="card"
            style={{
              width: '100%',
              maxWidth: '440px',
              padding: '24px',
              background: '#FFFFFF',
              border: '2px solid var(--color-border)',
              borderRadius: '2px',
              boxShadow: '4px 4px 0 #1E293B',
            }}
          >
            <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 10px 0' }}>
              {confirmModal.title}
            </h3>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 20px 0' }}>
              {confirmModal.description}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
                className="btn btn-secondary"
                style={{ minHeight: '42px', fontSize: '13px' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmModal.confirmAction}
                className={`btn ${confirmModal.isDestructive ? 'btn-danger' : 'btn-primary'}`}
                style={{
                  minHeight: '42px',
                  fontSize: '13px',
                }}
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
