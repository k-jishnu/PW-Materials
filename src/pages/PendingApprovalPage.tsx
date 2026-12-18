// src/pages/PendingApprovalPage.tsx
//
// Phase 4: Pending Approval Page
// Displayed to registered users awaiting Administrator authorization.
// Restricts all access to material records, exports, and uploads.
//

import React, { useState } from 'react';
import { Clock, RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';

interface PendingApprovalPageProps {
  onNavigate: (route: any) => void;
}

export const PendingApprovalPage: React.FC<PendingApprovalPageProps> = ({ onNavigate }) => {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const [isChecking, setIsChecking] = useState(false);
  const [checkStatusMessage, setCheckStatusMessage] = useState<string | null>(null);

  const handleRefresh = async () => {
    setIsChecking(true);
    setCheckStatusMessage(null);
    try {
      await refreshProfile();
      // If approved, refreshProfile updates state and router will redirect
      setCheckStatusMessage('Status checked. Still pending administrator review.');
    } catch (e) {
      console.error('Error checking status:', e);
      setCheckStatusMessage('Could not verify status. Please check your connection.');
    } finally {
      setIsChecking(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    onNavigate('/login');
  };

  const accountName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    'Registered User';
  const accountEmail = user?.email || profile?.email || 'N/A';
  const registrationMethod =
    profile?.registration_method ||
    profile?.auth_provider ||
    user?.app_metadata?.provider ||
    'Email';

  return (
    <div className="pending-approval-page bg-graph-paper">
      <div className="card pending-approval-card">
        {/* Compact Header */}
        <div className="pending-approval-header">
          <div className="pending-approval-icon">
            <Clock size={22} strokeWidth={2.2} color="#1E293B" />
          </div>

          <h1 className="pending-approval-title">
            Your account is awaiting administrator approval.
          </h1>

          <p className="pending-approval-desc">
            Every new account must be approved by an administrator before you can access materials, invoices, and exports.
          </p>
        </div>

        <div className="pending-approval-body">
          {/* Account Details Box */}
          <div className="pending-approval-details">
            <div className="pending-approval-row">
              <span className="pending-approval-label">Account Name</span>
              <span className="pending-approval-value" title={accountName}>
                {accountName}
              </span>
            </div>

            <div className="pending-approval-row pending-approval-row-email">
              <span className="pending-approval-label">Account Email</span>
              <span className="pending-approval-value" title={accountEmail}>
                {accountEmail}
              </span>
            </div>

            <div className="pending-approval-row">
              <span className="pending-approval-label">Approval Status</span>
              <span className="pending-approval-badge">PENDING REVIEW</span>
            </div>

            <div className="pending-approval-row">
              <span className="pending-approval-label">Registration Method</span>
              <span className="pending-approval-value" style={{ textTransform: 'capitalize' }}>
                {registrationMethod}
              </span>
            </div>
          </div>

          {/* Check Status Feedback */}
          {checkStatusMessage && (
            <div className="pending-approval-feedback">
              {checkStatusMessage}
            </div>
          )}

          {/* Action Buttons */}
          <div className="pending-approval-actions">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isChecking}
              className="btn btn-primary pending-approval-btn"
            >
              <RefreshCw size={15} className={isChecking ? 'animate-spin' : ''} />
              <span>{isChecking ? 'Checking...' : 'Refresh Status'}</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="btn btn-secondary pending-approval-btn"
            >
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          </div>

          {/* Guidance Footer */}
          <p className="pending-approval-footer">
            Need expedited access? Contact your PW Materials administrator directly.
          </p>
        </div>
      </div>
    </div>
  );
};
