// src/pages/MaterialsPage.tsx
//
// Page 2: Materials
// Dedicated Materials page with Inventory Ledger & Project Budgets / Spend Analytics.
//

import React, { useState, Suspense, lazy } from 'react';
import { Material, PurchaseRecord } from '@/types';
import { MaterialsTable } from '@/components/MaterialsList/MaterialsTable';
import { ActiveRoute } from '@/hooks/useAppRouter';
import { Table as TableIcon, PieChart } from 'lucide-react';

const SpendAnalyticsDashboard = lazy(() =>
  import('@/components/Analytics/SpendAnalyticsDashboard').then((m) => ({
    default: m.SpendAnalyticsDashboard,
  }))
);

interface MaterialsPageProps {
  materials: Material[];
  purchases?: PurchaseRecord[];
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onUpdateField: (id: string, field: any, value: any) => void;
  onOpenAdd: () => void;
  onNavigate?: (route: ActiveRoute) => void;
  isReadOnlyViewer?: boolean;
}

export const MaterialsPage: React.FC<MaterialsPageProps> = ({
  materials,
  purchases = [],
  onDelete,
  onDuplicate,
  onUpdateField,
  onOpenAdd,
  onNavigate,
  isReadOnlyViewer = false,
}) => {
  const [sectionView, setSectionView] = useState<'ledger' | 'analytics'>('ledger');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      {/* Crisp Bento Mode Strip: Inventory Ledger vs Budgets & Analytics */}
      <div
        style={{
          display: 'inline-flex',
          alignSelf: 'flex-start',
          border: '2px solid var(--color-border)',
          borderRadius: '2px',
          overflow: 'hidden',
          background: '#FFFFFF',
          boxShadow: 'var(--shadow-hard-xs)',
        }}
      >
        <button
          type="button"
          onClick={() => setSectionView('ledger')}
          style={{
            height: '40px',
            padding: '0 16px',
            border: 'none',
            borderRight: '2px solid var(--color-border)',
            background: sectionView === 'ledger' ? 'var(--accent-lime)' : '#FFFFFF',
            color: '#1E293B',
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            whiteSpace: 'nowrap',
          }}
        >
          <TableIcon size={14} strokeWidth={2.3} />
          <span style={{ whiteSpace: 'nowrap' }}>LEDGER</span>
        </button>
        <button
          type="button"
          onClick={() => setSectionView('analytics')}
          style={{
            height: '40px',
            padding: '0 16px',
            border: 'none',
            background: sectionView === 'analytics' ? 'var(--accent-lavender)' : '#FFFFFF',
            color: '#1E293B',
            fontSize: '12px',
            fontWeight: 700,
            textTransform: 'uppercase',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            whiteSpace: 'nowrap',
          }}
        >
          <PieChart size={14} strokeWidth={2.3} />
          <span style={{ whiteSpace: 'nowrap' }}>ANALYTICS</span>
        </button>
      </div>

      {sectionView === 'ledger' ? (
        <MaterialsTable
          materials={materials}
          purchases={purchases}
          onDelete={onDelete}
          onDuplicate={onDuplicate}
          onUpdateField={onUpdateField}
          onOpenAdd={onOpenAdd}
          onNavigate={onNavigate}
          isReadOnlyViewer={isReadOnlyViewer}
        />
      ) : (
        <Suspense fallback={<div className="card" style={{ padding: '24px', fontSize: '12px' }}>Loading analytics...</div>}>
          <SpendAnalyticsDashboard purchases={purchases} isReadOnlyViewer={isReadOnlyViewer} />
        </Suspense>
      )}
    </div>
  );
};
