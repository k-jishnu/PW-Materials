// src/pages/CapturePage.tsx
//
// Page 1: Capture
// Hero Split Bento Grid + Horizontal Quick Stats Strip
//

import React, { useMemo } from 'react';
import { PhotoCapture } from '@/components/PhotoSection/PhotoCapture';
import { ArrowRight } from 'lucide-react';
import { Material, PurchaseRecord } from '@/types';
import { ActiveRoute } from '@/hooks/useAppRouter';

interface CapturePageProps {
  onPhotoProcessed: (imageBase64: string) => Promise<void>;
  isProcessing: boolean;
  processingProgress: number;
  processingStage?: string;
  processingStatusMessage?: string;
  processingElapsedSeconds?: number;
  onCancelProcessing?: () => void;
  recognitionError?: string | null;
  onClearError?: () => void;
  onManualEntryWithPhoto?: (photoUrl: string) => void;
  isReadOnlyViewer?: boolean;
  materials?: Material[];
  purchases?: PurchaseRecord[];
  pendingApprovalsCount?: number;
  isAdmin?: boolean;
  onNavigate?: (route: ActiveRoute) => void;
}

export const CapturePage: React.FC<CapturePageProps> = ({
  onPhotoProcessed,
  isProcessing,
  processingProgress,
  processingStage,
  processingStatusMessage,
  processingElapsedSeconds,
  onCancelProcessing,
  recognitionError,
  onClearError,
  onManualEntryWithPhoto,
  isReadOnlyViewer = false,
  materials = [],
  purchases = [],
  pendingApprovalsCount = 0,
  isAdmin = false,
  onNavigate,
}) => {
  const { invoiceCount, monthlySpend } = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();

    const invoiceSet = new Set<string>();
    let monthTotal = 0;

    purchases.forEach((rec) => {
      if (rec.invoiceNumber && rec.invoiceNumber.trim()) {
        invoiceSet.add(rec.invoiceNumber.trim());
      } else {
        invoiceSet.add(rec.id);
      }

      const dt = new Date(rec.date || rec.createdAt || '');
      if (!Number.isNaN(dt.getTime()) && dt.getMonth() === curMonth && dt.getFullYear() === curYear) {
        const amt = rec.netAmount ?? ((rec.totalPrice ?? (rec.unitPrice || 0) * (rec.quantity || 0)) + (rec.gstAmount || 0));
        monthTotal += amt;
      }
    });

    // Fallback compute from materials if purchases list wasn't populated
    if (purchases.length === 0 && materials.length > 0) {
      materials.forEach((m) => {
        if (m.invoiceNumber?.trim()) {
          invoiceSet.add(m.invoiceNumber.trim());
        }
        const dt = new Date(m.createdAt || '');
        if (!Number.isNaN(dt.getTime()) && dt.getMonth() === curMonth && dt.getFullYear() === curYear) {
          const sub = (m.price.value ?? 0) * (m.quantity.value.value ?? 0);
          const gst = m.gst.isGSTInvoice && m.gst.rate !== null ? (sub * m.gst.rate) / 100 : 0;
          monthTotal += sub + gst;
        }
      });
    }

    return {
      invoiceCount: invoiceSet.size,
      monthlySpend: monthTotal,
    };
  }, [purchases, materials]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', width: '100%' }}>
      {/* Clean Graph-Paper Capture Cell */}
      <div className="bento-hero-single bg-graph-paper">
        <PhotoCapture
          onPhotoProcessed={onPhotoProcessed}
          isProcessing={isProcessing}
          processingProgress={processingProgress}
          processingStage={processingStage}
          processingStatusMessage={processingStatusMessage}
          processingElapsedSeconds={processingElapsedSeconds}
          onCancelProcessing={onCancelProcessing}
          recognitionError={recognitionError}
          onClearError={onClearError}
          onManualEntryWithPhoto={onManualEntryWithPhoto}
          isReadOnlyViewer={isReadOnlyViewer}
        />
      </div>

      {/* Horizontal Quick Stats Strip Below Hero */}
      <div className="bento-stats-strip">
        <div className="bento-stats-lead">
          <h3 style={{ fontSize: '15px', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>QUICK STATS</span>
            <ArrowRight size={15} strokeWidth={2.5} />
          </h3>
          <span style={{ fontSize: '11px', color: 'var(--text-primary)', fontWeight: 600 }}>
            Live workspace summary
          </span>
        </div>

        <button
          type="button"
          onClick={() => onNavigate?.('/materials')}
          className="bento-stats-cell"
          style={{ border: 'none', textAlign: 'left', cursor: onNavigate ? 'pointer' : 'default' }}
        >
          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            Total Materials
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {materials.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate?.('/export')}
          className="bento-stats-cell"
          style={{ border: 'none', textAlign: 'left', cursor: onNavigate ? 'pointer' : 'default' }}
        >
          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            Total Invoices
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)' }}>
            {invoiceCount}
          </span>
        </button>

        <div className="bento-stats-cell">
          <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
            This Month Spend
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)' }}>
            ₹{Math.round(monthlySpend).toLocaleString('en-IN')}
          </span>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => onNavigate?.('/admin/users')}
            className="bento-stats-cell"
            style={{
              border: 'none',
              textAlign: 'left',
              cursor: onNavigate ? 'pointer' : 'default',
              background: pendingApprovalsCount > 0 ? 'var(--accent-amber)' : '#FFFFFF',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase' }}>
              Pending Approvals
            </span>
            <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {pendingApprovalsCount}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};
