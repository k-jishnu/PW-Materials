// src/App.tsx
//
// ============================================================
// PW MATERIALS — COMPLETE AUTHENTICATION & USER MANAGEMENT
// ============================================================
// - Auth Routes: /login, /signup, /forgot-password, /reset-password,
//                /pending-approval, /access-denied, /auth/callback
// - Four Core Pages: /capture, /materials, /export, /settings
// - Admin Route: /admin/users (Root Admin & Admin only)
// - Approval Workflow: Pending users are strictly restricted to /pending-approval
// ============================================================

import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Header } from '@/components/Layout/Header';
import { BottomNav } from '@/components/Layout/BottomNav';
import { ToastProvider, useToast } from '@/components/Toast/ToastContext';
import type { ReviewItemData, ModalInitialData } from '@/components/MaterialsList/AddMaterialModal';
import { useAIRecognition } from '@/hooks/useAIRecognition';

const CapturePage = lazy(() => import('@/pages/CapturePage').then((m) => ({ default: m.CapturePage })));
const MaterialsPage = lazy(() => import('@/pages/MaterialsPage').then((m) => ({ default: m.MaterialsPage })));
const ExportPage = lazy(() => import('@/pages/ExportPage').then((m) => ({ default: m.ExportPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AdminUsersPage = lazy(() => import('@/pages/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })));
const LoginPage = lazy(() => import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const SignupPage = lazy(() => import('@/pages/SignupPage').then((m) => ({ default: m.SignupPage })));
const ForgotPasswordPage = lazy(() => import('@/pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })));
const PendingApprovalPage = lazy(() => import('@/pages/PendingApprovalPage').then((m) => ({ default: m.PendingApprovalPage })));
const AccessDeniedPage = lazy(() => import('@/pages/AccessDeniedPage').then((m) => ({ default: m.AccessDeniedPage })));
const AuthCallbackPage = lazy(() => import('@/pages/AuthCallbackPage').then((m) => ({ default: m.AuthCallbackPage })));
const AddMaterialModal = lazy(() => import('@/components/MaterialsList/AddMaterialModal').then((m) => ({ default: m.AddMaterialModal })));
import { useMaterials } from '@/hooks/useMaterials';
import { useAppRouter } from '@/hooks/useAppRouter';
import { useAuthProvider, AuthContext } from '@/hooks/useAuth';
import { PurchaseRecord, GatewayConfig, SupabaseConfig } from '@/types';
import { gatewayAPI } from '@/services/gatewayAPI';
import { supabaseService } from '@/services/supabaseClient';
import { authService } from '@/services/authService';
import { getPurchases } from '@/services/localDataService';
import { RefreshCw } from 'lucide-react';

const AppContent: React.FC = () => {
  const authState = useAuthProvider();
  const {
    approvalStatus,
    isLoading: authLoading,
    isAuthenticated,
    isApproved,
    isAdmin,
    isReadOnlyViewer,
  } = authState;

  const { showToast } = useToast();
  const { currentRoute, navigate } = useAppRouter();

  // Deep-link section state for Settings (from top header avatar dropdown)
  const [settingsTargetSection, setSettingsTargetSection] = useState<{
    section: 'account' | 'users';
    nonce: number;
  } | null>(null);

  // Add / Review Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [modalInitialData, setModalInitialData] = useState<ModalInitialData | null>(null);

  // Config objects
  const [gatewayConfig, setGatewayConfig] = useState<GatewayConfig>(() => gatewayAPI.getConfig());
  const [supabaseConfig, setSupabaseConfig] = useState<SupabaseConfig>(() => supabaseService.getConfig());

  // Purchases managed via localDataService & useMaterials
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => getPurchases());

  // Pending approvals badge/stat count for admins
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);

  // Recognition error state
  const [recognitionError, setRecognitionError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin || !isApproved) {
      setPendingApprovalsCount(0);
      return;
    }
    let cancelled = false;
    authService
      .getAllProfiles()
      .then((list) => {
        if (!cancelled) {
          setPendingApprovalsCount(list.filter((p) => p.approval_status === 'PENDING').length);
        }
      })
      .catch(() => {
        // Non-blocking stat count fetch
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, isApproved]);

  // Idle-prefetch main workspace tabs after initial paint so navigation feels instant
  useEffect(() => {
    if (!isApproved) return;
    const timer = setTimeout(() => {
      void import('@/pages/MaterialsPage');
      void import('@/pages/ExportPage');
      void import('@/pages/SettingsPage');
    }, 900);
    return () => clearTimeout(timer);
  }, [isApproved]);

  const handlePurchaseAdded = React.useCallback((record: PurchaseRecord) => {
    setPurchases((prev) => [record, ...prev.filter((p) => p.id !== record.id)]);
  }, []);

  const handleRecordsSynced = React.useCallback((records: PurchaseRecord[]) => {
    setPurchases(records);
  }, []);

  const {
    materials,
    dbSyncStatus,
    syncNow,
    confirmMaterials,
    updateMaterialField,
    deleteMaterial,
    duplicateMaterial,
  } = useMaterials({
    onPurchaseAdded: handlePurchaseAdded,
    onRecordsSynced: handleRecordsSynced,
    canSyncCloud: !authLoading && (!supabaseService.getClient() || isApproved),
    syncIdentityKey: authState.user?.id || 'anon',
  });

  const {
    recognize,
    isRecognizing,
    progress,
    stage,
    statusMessage,
    elapsedSeconds,
    cancelRecognition,
  } = useAIRecognition();

  // ==========================================================================
  // ROUTE PROTECTION & REDIRECT LOGIC
  // ==========================================================================
  const isAuthRoute =
    currentRoute === '/login' ||
    currentRoute === '/signup' ||
    currentRoute === '/forgot-password' ||
    currentRoute === '/reset-password' ||
    currentRoute === '/auth/callback';

  useEffect(() => {
    if (authLoading) return;

    const hasSupabaseClient = !!supabaseService.getClient();

    if (!hasSupabaseClient) {
      return;
    }

    if (!isAuthenticated) {
      if (!isAuthRoute) {
        navigate('/login');
      }
    } else {
      if (approvalStatus === 'PENDING') {
        if (currentRoute !== '/pending-approval') {
          navigate('/pending-approval');
        }
      } else if (approvalStatus === 'REJECTED') {
        if (currentRoute !== '/access-denied') {
          navigate('/access-denied');
        }
      } else if (approvalStatus === 'SUSPENDED') {
        if (currentRoute !== '/access-denied') {
          navigate('/access-denied');
        }
      } else if (isApproved) {
        if (
          isAuthRoute ||
          currentRoute === '/pending-approval' ||
          currentRoute === '/access-denied'
        ) {
          navigate('/capture');
        } else if (currentRoute === '/admin/users' && !isAdmin) {
          navigate('/capture');
        }
      }
    }
  }, [
    authLoading,
    isAuthenticated,
    isApproved,
    approvalStatus,
    currentRoute,
    isAuthRoute,
    isAdmin,
    navigate,
  ]);

  if (authLoading) {
    return (
      <div
        className="bg-graph-paper"
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
        }}
      >
        <div
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '2px',
            background: 'var(--accent-lime)',
            border: '2px solid var(--color-border)',
            boxShadow: 'var(--shadow-hard-xs)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <RefreshCw size={22} className="animate-spin" color="#1E293B" />
        </div>
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          Authenticating PW Materials...
        </span>
      </div>
    );
  }

  // Standalone Auth Screens (No Header / No Bottom Nav)
  const routeSpinner = (
    <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <RefreshCw size={20} className="animate-spin" color="#1E293B" />
    </div>
  );

  if (currentRoute === '/login') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <LoginPage onNavigate={navigate} onSuccess={() => navigate('/capture')} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/signup') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <SignupPage onNavigate={navigate} onSuccess={() => navigate('/pending-approval')} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/forgot-password') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <ForgotPasswordPage onNavigate={navigate} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/reset-password') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <ResetPasswordPage onNavigate={navigate} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/pending-approval') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <PendingApprovalPage onNavigate={navigate} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/access-denied') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <AccessDeniedPage onNavigate={navigate} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  if (currentRoute === '/auth/callback') {
    return (
      <AuthContext.Provider value={authState}>
        <Suspense fallback={routeSpinner}>
          <AuthCallbackPage onNavigate={navigate} />
        </Suspense>
      </AuthContext.Provider>
    );
  }

  // ==========================================================================
  // CORE APPLICATION SCREENS (Protected & Approved)
  // ==========================================================================

  const handlePhotoProcessed = async (imageBase64: string) => {
    if (isReadOnlyViewer) {
      showToast('View-only access — contact an admin to add materials.', 'info');
      return;
    }
    setRecognitionError(null);
    try {
      const result = await recognize(imageBase64);
      const isMaterialPhoto = result.documentType === 'material_photo' || !result.documentType;

      const mappedItems: ReviewItemData[] =
        result.allLineItems && result.allLineItems.length > 0
          ? result.allLineItems.map((li) => ({
              item: li.item_name || li.description || '',
              vendor: isMaterialPhoto ? '' : (result.vendor?.name || ''),
              price: li.unit_price != null ? Number(li.unit_price) : '',
              company: isMaterialPhoto
                ? (result.vendor?.name || '')
                : (result.company?.name || ''),
              qtyValue: li.quantity != null ? Number(li.quantity) : '',
              qtyUnit: li.unit || (isMaterialPhoto ? 'nos' : "no's"),
              gstRate: result.gst?.rate != null ? Number(result.gst.rate) : 18,
              isGSTInvoice: Boolean(result.gst?.isGSTInvoice && result.gst?.rate && Number(result.gst.rate) > 0),
              date: isMaterialPhoto
                ? new Date().toISOString().split('T')[0]
                : (result.invoiceDate || new Date().toISOString().split('T')[0]),
              invoiceNumber: isMaterialPhoto ? '' : (result.invoiceNumber || ''),
              photoUrl: imageBase64,
              confidenceScore: li.confidence_score || 0.95,
            }))
          : [
              {
                item: result.item?.name || '',
                vendor: isMaterialPhoto ? '' : (result.vendor?.name || ''),
                price: result.price?.amount != null ? Number(result.price.amount) : '',
                company: isMaterialPhoto
                  ? (result.vendor?.name || '')
                  : (result.company?.name || ''),
                qtyValue: result.quantity?.value != null ? Number(result.quantity.value) : 1,
                qtyUnit: result.quantity?.unit || (isMaterialPhoto ? 'nos' : "no's"),
                gstRate: result.gst?.rate != null ? Number(result.gst.rate) : 18,
                isGSTInvoice: Boolean(result.gst?.isGSTInvoice && result.gst?.rate && Number(result.gst.rate) > 0),
                date: isMaterialPhoto
                  ? new Date().toISOString().split('T')[0]
                  : (result.invoiceDate || new Date().toISOString().split('T')[0]),
                invoiceNumber: isMaterialPhoto ? '' : (result.invoiceNumber || ''),
                photoUrl: imageBase64,
                confidenceScore: result.item?.confidence || 0.95,
              },
            ];

      setModalInitialData({
        items: mappedItems,
        source: 'ai',
        photoUrl: imageBase64,
        documentType: isMaterialPhoto ? 'material_photo' : (result.documentType === 'receipt' ? 'receipt' : 'invoice'),
        extractedGrandTotal: isMaterialPhoto ? null : (result.totalAmount ?? null),
        extractedSubtotal: isMaterialPhoto ? null : (result.subtotal ?? null),
        extractedTaxAmount: isMaterialPhoto ? null : (result.taxAmount ?? null),
        extractedLineSum: isMaterialPhoto ? null : (result.computedLineSum ?? null),
        totalMismatch: isMaterialPhoto ? false : Boolean(result.totalMismatch),
        totalDifference: isMaterialPhoto ? null : (result.totalDifference ?? null),
        billNotes: result.notes || undefined,
      });
      setIsAddModalOpen(true);
    } catch (err: any) {
      if (err.name === 'AbortError' || err.message?.includes('aborted') || err.message?.includes('cancelled')) {
        return;
      }
      const safeMsg = err.message || 'Material recognition could not be completed.';
      setRecognitionError(safeMsg);
    }
  };

  const handleOpenManualAdd = () => {
    if (isReadOnlyViewer) {
      showToast('View-only access — contact an admin to add materials.', 'info');
      return;
    }
    setModalInitialData(null);
    setIsAddModalOpen(true);
  };

  const handleManualEntryWithPhoto = (photoUrl: string) => {
    if (isReadOnlyViewer) {
      showToast('View-only access — contact an admin to add materials.', 'info');
      return;
    }
    setRecognitionError(null);
    setModalInitialData({
      items: [
        {
          item: '',
          vendor: '',
          company: '',
          price: '',
          qtyValue: 1,
          qtyUnit: "no's",
          gstRate: 18,
          isGSTInvoice: false,
          date: new Date().toISOString().split('T')[0],
          invoiceNumber: '',
          photoUrl: photoUrl,
          confidenceScore: 1.0,
        },
      ],
      source: 'manual',
      photoUrl: photoUrl,
      documentType: 'material_photo',
    });
    setIsAddModalOpen(true);
  };

  const handleModalSubmit = async (
    items: ReviewItemData[],
    billMeta?: {
      extractedGrandTotal?: number | null;
      extractedSubtotal?: number | null;
      extractedTaxAmount?: number | null;
      notes?: string;
      documentType?: 'material_photo' | 'invoice' | 'receipt' | 'unknown';
    }
  ) => {
    const res = await confirmMaterials(items, billMeta);
    if (res.success) {
      setPurchases(getPurchases());
      if (res.dbWarning) {
        showToast(`Saved locally. Sync notice: ${res.dbWarning}`, 'info');
      } else {
        showToast(
          `Synced ${items.length} ${items.length === 1 ? 'purchase' : 'purchases'}${res.syncedToCloud ? ' to invoices, purchases & materials' : ''}.`,
          'success'
        );
      }
      navigate('/materials');
    } else if (res.error) {
      showToast(res.error, 'error');
    }
    return res;
  };

  const handleDeleteMaterial = (id: string) => {
    if (isReadOnlyViewer) return;
    deleteMaterial(id);
    setPurchases(getPurchases());
    showToast('Material deleted.', 'info');
  };

  const handleDuplicateMaterial = (id: string) => {
    if (isReadOnlyViewer) return;
    duplicateMaterial(id);
    setPurchases(getPurchases());
    showToast('Material duplicated.', 'success');
  };

  const handleSaveGatewayConfig = (cfg: Partial<GatewayConfig>) => {
    gatewayAPI.saveConfig(cfg);
    setGatewayConfig(gatewayAPI.getConfig());
  };

  const handleSaveSupabaseConfig = (cfg: Partial<SupabaseConfig>) => {
    supabaseService.saveConfig(cfg);
    setSupabaseConfig(supabaseService.getConfig());
  };

  const handleOpenSettingsSection = (section: 'account' | 'users') => {
    setSettingsTargetSection({ section, nonce: Date.now() });
    navigate('/settings');
  };

  const allExportableRecords = purchases.length > 0 ? purchases : getPurchases();

  return (
    <AuthContext.Provider value={authState}>
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Header
          currentRoute={currentRoute}
          onNavigate={navigate}
          onOpenSettingsSection={handleOpenSettingsSection}
          draftCount={isAddModalOpen && modalInitialData?.source === 'ai' ? modalInitialData.items.length : 0}
        />

        <main className="app-container" style={{ flex: 1 }}>
          <Suspense fallback={routeSpinner}>
            {currentRoute === '/capture' && (
              <CapturePage
                onPhotoProcessed={handlePhotoProcessed}
                isProcessing={isRecognizing}
                processingProgress={progress}
                processingStage={stage}
                processingStatusMessage={statusMessage}
                processingElapsedSeconds={elapsedSeconds}
                onCancelProcessing={cancelRecognition}
                recognitionError={recognitionError}
                onClearError={() => setRecognitionError(null)}
                onManualEntryWithPhoto={handleManualEntryWithPhoto}
                isReadOnlyViewer={isReadOnlyViewer}
                materials={materials}
                purchases={allExportableRecords}
                pendingApprovalsCount={pendingApprovalsCount}
                isAdmin={isAdmin}
                onNavigate={navigate}
              />
            )}

            {currentRoute === '/materials' && (
              <MaterialsPage
                materials={materials}
                purchases={allExportableRecords}
                onDelete={handleDeleteMaterial}
                onDuplicate={handleDuplicateMaterial}
                onUpdateField={updateMaterialField}
                onOpenAdd={handleOpenManualAdd}
                onNavigate={navigate}
                isReadOnlyViewer={isReadOnlyViewer}
              />
            )}

            {currentRoute === '/export' && (
              <ExportPage purchases={allExportableRecords} />
            )}

            {currentRoute === '/settings' && (
              <SettingsPage
                gatewayConfig={gatewayConfig}
                onSaveGatewayConfig={handleSaveGatewayConfig}
                supabaseConfig={supabaseConfig}
                onSaveSupabaseConfig={handleSaveSupabaseConfig}
                savedMaterialsCount={materials.length}
                dbSyncStatus={dbSyncStatus}
                onSyncDatabase={syncNow}
                onNavigate={navigate}
                targetSection={settingsTargetSection}
              />
            )}

            {currentRoute === '/admin/users' && isAdmin && (
              <AdminUsersPage />
            )}
          </Suspense>
        </main>

        <BottomNav
          currentRoute={currentRoute}
          onNavigate={navigate}
          draftCount={isAddModalOpen && modalInitialData?.source === 'ai' ? modalInitialData.items.length : 0}
        />

        {isAddModalOpen && (
          <Suspense fallback={null}>
            <AddMaterialModal
              isOpen={isAddModalOpen}
              onClose={() => {
                setIsAddModalOpen(false);
                setModalInitialData(null);
              }}
              onAdd={handleModalSubmit}
              initialData={modalInitialData}
              existingPurchases={allExportableRecords}
            />
          </Suspense>
        )}
      </div>
    </AuthContext.Provider>
  );
};

export const App: React.FC = () => (
  <ToastProvider>
    <AppContent />
  </ToastProvider>
);
