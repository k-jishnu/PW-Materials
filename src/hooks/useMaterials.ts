// src/hooks/useMaterials.ts
//
// ============================================================
// PHASE 2 FIX + SUPABASE LIVE SYNC:
// - AI Recognition populates Review Modal ONLY.
// - Confirmed records persist in both localStorage (offline resilience)
//   and Supabase PostgreSQL (invoices, purchases, materials).
// - Existing local-only records auto-sync up to Supabase once authenticated.
// ============================================================

import { useState, useCallback, useEffect, useRef } from 'react';
import { Material, PurchaseRecord } from '@/types';
import {
  getPurchases,
  addPurchase,
  insertMaterial,
  deletePurchase,
  updatePurchase,
} from '@/services/localDataService';
import { supabaseService } from '@/services/supabaseClient';
import { savePhoto, deletePhoto } from '@/services/localPhotoStorage';
import { preferencesService } from '@/services/preferencesService';
import { ReviewItemData } from '@/components/MaterialsList/AddMaterialModal';

const SYNCED_IDS_STORAGE_KEY = 'pw_materials_synced_ids';

export interface DbSyncStatus {
  isSyncing: boolean;
  connected: boolean;
  configured: boolean;
  remoteInvoicesCount: number;
  remotePurchasesCount: number;
  remoteMaterialsCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

function loadSyncedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SYNCED_IDS_STORAGE_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {
    // Ignore
  }
  return new Set();
}

function markIdsSynced(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const set = loadSyncedIds();
    ids.forEach((id) => set.add(id));
    localStorage.setItem(SYNCED_IDS_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore
  }
}

function removeSyncedId(id: string): void {
  try {
    const set = loadSyncedIds();
    if (set.delete(id)) {
      localStorage.setItem(SYNCED_IDS_STORAGE_KEY, JSON.stringify(Array.from(set)));
    }
  } catch {
    // Ignore
  }
}

const mapPurchaseToMaterial = (p: PurchaseRecord): Material => ({
  id: p.id,
  sku: p.sku || `PUR-${p.id.slice(-6)}`,
  item: {
    value: p.item,
    confidence: 'high',
    confidenceScore: p.confidenceAverage || 1.0,
    source: p.aiRecognized ? 'ai' : 'manual',
  },
  vendor: { value: p.vendor, confidence: 'high', confidenceScore: 1.0, source: 'manual' },
  price: { value: p.unitPrice, confidence: 'high', confidenceScore: 1.0, source: 'manual' },
  company: { value: p.company || '', confidence: 'high', confidenceScore: 1.0, source: 'manual' },
  project: p.project || preferencesService.getRecordProject(p.id) || undefined,
  quantity: {
    value: { value: p.quantity, unit: p.unit },
    confidence: 'high',
    confidenceScore: 1.0,
    source: 'manual',
  },
  gst: {
    rate: p.gstRate,
    isGSTInvoice: p.isGSTInvoice,
    confidence: 'high',
    confidenceScore: 1.0,
    source: 'manual',
  },
  invoiceNumber: p.invoiceNumber,
  photoUrl: p.photoUrl,
  createdAt: p.createdAt || p.date,
  updatedAt: p.createdAt || p.date,
  status: 'saved',
});

export interface UseMaterialsOptions {
  onPurchaseAdded?: (record: PurchaseRecord) => void;
  onRecordsSynced?: (records: PurchaseRecord[]) => void;
  canSyncCloud?: boolean;
  syncIdentityKey?: string;
}

export const useMaterials = (options?: UseMaterialsOptions) => {
  const { onPurchaseAdded, onRecordsSynced, canSyncCloud = true, syncIdentityKey = 'anon' } = options || {};

  // Clear any legacy unconfirmed drafts from localStorage so they never contaminate the Materials list
  useEffect(() => {
    try {
      localStorage.removeItem('pw_materials_local_draft_materials');
    } catch {
      // Ignore
    }
  }, []);

  const [savedMaterials, setSavedMaterials] = useState<Material[]>(() =>
    getPurchases().map(mapPurchaseToMaterial)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [dbSyncStatus, setDbSyncStatus] = useState<DbSyncStatus>({
    isSyncing: false,
    connected: false,
    configured: Boolean(supabaseService.getClient()),
    remoteInvoicesCount: 0,
    remotePurchasesCount: 0,
    remoteMaterialsCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });

  const syncInFlightRef = useRef(false);

  const refreshSavedMaterials = useCallback(() => {
    const records = getPurchases();
    setSavedMaterials(records.map(mapPurchaseToMaterial));
    onRecordsSynced?.(records);
  }, [onRecordsSynced]);

  // ---------------------------------------------------------------------------
  // Bidirectional Sync between local cache & Supabase PostgreSQL
  // ---------------------------------------------------------------------------
  const syncWithSupabase = useCallback(
    async (forcePushAllLocal = false): Promise<{ syncedCount: number; error?: string }> => {
      if (syncInFlightRef.current) return { syncedCount: 0 };

      const client = supabaseService.getClient();
      if (!client) {
        setDbSyncStatus((prev) => ({
          ...prev,
          configured: false,
          connected: false,
          isSyncing: false,
        }));
        return { syncedCount: 0 };
      }

      syncInFlightRef.current = true;
      setDbSyncStatus((prev) => ({ ...prev, isSyncing: true, configured: true, lastError: null }));

      try {
        const localRecords = getPurchases();
        const syncedIds = loadSyncedIds();

        // 1. Push any local records not yet confirmed synced (or all local records if forced)
        const recordsToPush = forcePushAllLocal
          ? localRecords
          : localRecords.filter((rec) => !syncedIds.has(rec.id));

        let syncedCount = 0;
        let syncError: string | undefined;

        if (recordsToPush.length > 0) {
          const pushResult = await supabaseService.syncLocalRecordsToSupabase(recordsToPush);
          syncedCount = pushResult.syncedCount;
          if (pushResult.error) {
            syncError = pushResult.error;
          }
        }

        // 2. Fetch authoritative remote records, live stats & synced preferences/projects
        const [remoteRecords, stats, prefSync] = await Promise.all([
          supabaseService.getRemotePurchasesOnly(),
          supabaseService.getDatabaseStats(),
          preferencesService.pullFromSupabase(),
        ]);

        let finalError = syncError || stats.error || null;
        const projectMap = prefSync.prefs.recordProjects || {};

        if (remoteRecords !== null) {
          const remoteIds = new Set(remoteRecords.map((r) => r.id));
          markIdsSynced(remoteRecords.map((r) => r.id));

          // Preserve unsynced local records (e.g., if RLS blocked insert) so no user data is lost
          const unsyncedLocal = localRecords.filter((r) => !remoteIds.has(r.id) && !syncedIds.has(r.id));
          const merged = [...unsyncedLocal, ...remoteRecords].map((rec) => ({
            ...rec,
            project: rec.project || projectMap[rec.id] || undefined,
          }));
          merged.sort((a, b) => (b.createdAt || b.date || '').localeCompare(a.createdAt || a.date || ''));

          supabaseService.savePurchasesLocally(merged);
          setSavedMaterials(merged.map(mapPurchaseToMaterial));
          onRecordsSynced?.(merged);
        }

        setDbSyncStatus({
          isSyncing: false,
          configured: stats.configured,
          connected: stats.connected,
          remoteInvoicesCount: stats.invoicesCount,
          remotePurchasesCount: stats.purchasesCount,
          remoteMaterialsCount: stats.materialsCount,
          lastSyncedAt: new Date().toISOString(),
          lastError: finalError,
        });

        return { syncedCount, error: finalError || undefined };
      } catch (err: any) {
        const message = err?.message || 'Database synchronization failed.';
        setDbSyncStatus((prev) => ({
          ...prev,
          isSyncing: false,
          connected: false,
          lastError: message,
        }));
        return { syncedCount: 0, error: message };
      } finally {
        syncInFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [onRecordsSynced]
  );

  // Run initial cloud sync once auth/approval is ready
  useEffect(() => {
    if (!canSyncCloud) return;
    void syncWithSupabase(false);
  }, [canSyncCloud, syncIdentityKey, syncWithSupabase]);

  // ---------------------------------------------------------------------------
  // Submit verified items from the Review Form (1 invoice, N purchases, unique names in materials)
  // ---------------------------------------------------------------------------
  const confirmMaterials = useCallback(
    async (
      itemsData: ReviewItemData[],
      billMeta?: {
        extractedGrandTotal?: number | null;
        extractedSubtotal?: number | null;
        extractedTaxAmount?: number | null;
        notes?: string;
        documentType?: 'material_photo' | 'invoice' | 'receipt' | 'unknown';
      }
    ) => {
      const addedRecords: PurchaseRecord[] = [];
      let dbErrorMessage: string | null = null;
      let syncedToCloud = false;

      // Save photo to IndexedDB once if it's a data URL
      let persistentPhotoRef: string | undefined = undefined;
      let rawPhotoDataUrl: string | undefined = undefined;
      const photoItem = itemsData.find((it) => it.photoUrl && it.photoUrl.startsWith('data:'));
      if (photoItem && photoItem.photoUrl) {
        rawPhotoDataUrl = photoItem.photoUrl;
        const photoId = `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        try {
          persistentPhotoRef = await savePhoto(photoId, photoItem.photoUrl);
        } catch (e) {
          console.warn('Failed to persist photo in IndexedDB:', e);
        }
      }

      for (const itemData of itemsData) {
        const numericPrice =
          typeof itemData.price === 'number' && !isNaN(itemData.price) ? itemData.price : 0;
        const numericQty =
          typeof itemData.qtyValue === 'number' && !isNaN(itemData.qtyValue) ? itemData.qtyValue : 0;
        const numericGst =
          itemData.isGSTInvoice && typeof itemData.gstRate === 'number' && !isNaN(itemData.gstRate)
            ? itemData.gstRate
            : 0;

        const effectivePhoto =
          persistentPhotoRef ||
          (itemData.photoUrl && itemData.photoUrl.startsWith('idb://photos/')
            ? itemData.photoUrl
            : undefined);

        const res = insertMaterial({
          name: itemData.item,
          vendor: itemData.vendor || '',
          company: itemData.company || '',
          project: itemData.project?.trim() || undefined,
          price: numericPrice,
          quantity: numericQty,
          unit: itemData.qtyUnit || "no's",
          gstRate: numericGst,
          isGSTInvoice: itemData.isGSTInvoice,
          date: itemData.date,
          invoiceNumber: itemData.invoiceNumber,
          photoUrl: effectivePhoto,
          aiRecognized: true,
          confidenceAverage: itemData.confidenceScore ?? 0.95,
        });

        if (!res.success || !res.data) {
          return { success: false, error: res.error || 'Failed to save material.' };
        }

        const savedRec = res.data;
        if (savedRec.project) {
          void preferencesService.setRecordProject(savedRec.id, savedRec.project);
        }
        addedRecords.push(savedRec);
        onPurchaseAdded?.(savedRec);
      }

      // Persist once to Supabase strictly across invoices (1 row), purchases (N rows), materials (unique names only)
      if (supabaseService.getClient() && addedRecords.length > 0) {
        const billRes = await supabaseService.saveVerifiedBill(addedRecords, rawPhotoDataUrl, billMeta);
        if (billRes.success) {
          syncedToCloud = true;
          markIdsSynced(addedRecords.map((r) => r.id));
          if (billRes.storagePath) {
            for (const rec of addedRecords) {
              if (!rec.photoUrl?.startsWith('idb://')) {
                rec.photoUrl = billRes.storagePath;
                updatePurchase(rec.id, { photoUrl: billRes.storagePath });
              }
            }
          }
        } else if (billRes.error) {
          dbErrorMessage = billRes.error;
        }
      }

      refreshSavedMaterials();
      if (supabaseService.getClient()) {
        const stats = await supabaseService.getDatabaseStats();
        setDbSyncStatus((prev) => ({
          ...prev,
          configured: stats.configured,
          connected: stats.connected,
          remoteInvoicesCount: stats.invoicesCount,
          remotePurchasesCount: stats.purchasesCount,
          remoteMaterialsCount: stats.materialsCount,
          lastSyncedAt: new Date().toISOString(),
          lastError: dbErrorMessage || stats.error || null,
        }));
      }

      void import('canvas-confetti')
        .then((m) => m.default({ particleCount: 40, spread: 55, origin: { y: 0.7 } }))
        .catch(() => {});

      return {
        success: true,
        count: addedRecords.length,
        syncedToCloud,
        dbWarning: dbErrorMessage || undefined,
      };
    },
    [refreshSavedMaterials, onPurchaseAdded]
  );

  // ---------------------------------------------------------------------------
  // Manual material addition (from manual Add Material modal)
  // ---------------------------------------------------------------------------
  const addManualMaterial = useCallback(
    async (itemsData: ReviewItemData[] | ReviewItemData) => {
      const list = Array.isArray(itemsData) ? itemsData : [itemsData];
      const addedRecords: PurchaseRecord[] = [];
      let dbErrorMessage: string | null = null;

      for (const itemData of list) {
        const numericPrice =
          typeof itemData.price === 'number' && !isNaN(itemData.price) ? itemData.price : 0;
        const numericQty =
          typeof itemData.qtyValue === 'number' && !isNaN(itemData.qtyValue) ? itemData.qtyValue : 0;
        const numericGst =
          itemData.isGSTInvoice && typeof itemData.gstRate === 'number' && !isNaN(itemData.gstRate)
            ? itemData.gstRate
            : 0;

        const res = insertMaterial({
          name: itemData.item,
          vendor: itemData.vendor || '',
          company: itemData.company || 'PW',
          price: numericPrice,
          quantity: numericQty,
          unit: itemData.qtyUnit || "no's",
          gstRate: numericGst,
          isGSTInvoice: itemData.isGSTInvoice,
          date: itemData.date,
          invoiceNumber: itemData.invoiceNumber,
          aiRecognized: false,
          confidenceAverage: 1.0,
        });

        if (!res.success || !res.data) {
          return { success: false, error: res.error || 'Failed to save material.' };
        }

        const savedRec = res.data;
        addedRecords.push(savedRec);
        onPurchaseAdded?.(savedRec);

        if (supabaseService.getClient()) {
          const dbRes = await supabaseService.addPurchase(savedRec);
          if (dbRes.success) {
            markIdsSynced([savedRec.id]);
          } else if (dbRes.error) {
            dbErrorMessage = dbRes.error;
          }
        }
      }

      refreshSavedMaterials();

      void import('canvas-confetti')
        .then((m) => m.default({ particleCount: 40, spread: 55, origin: { y: 0.7 } }))
        .catch(() => {});

      return { success: true, dbWarning: dbErrorMessage || undefined };
    },
    [refreshSavedMaterials, onPurchaseAdded]
  );

  // ---------------------------------------------------------------------------
  // Inline field editing for saved cards
  // ---------------------------------------------------------------------------
  const updateMaterialField = useCallback(
    (id: string, field: 'item' | 'vendor' | 'price' | 'company' | 'project' | 'quantity' | 'gst' | 'sku', newValue: any) => {
      const existing = getPurchases().find((p) => p.id === id);
      if (!existing) return;

      const updates: Partial<PurchaseRecord> = {};

      if (field === 'item') {
        updates.item = newValue;
      } else if (field === 'vendor') {
        updates.vendor = newValue || '';
      } else if (field === 'price') {
        const pVal = newValue === '' || newValue === null || isNaN(Number(newValue)) ? 0 : Number(newValue);
        updates.unitPrice = pVal;
      } else if (field === 'company') {
        updates.company = newValue || 'PW';
      } else if (field === 'project') {
        updates.project = (newValue || '').trim() || undefined;
        void preferencesService.setRecordProject(id, updates.project || '');
      } else if (field === 'quantity') {
        const qVal =
          newValue?.value === '' || newValue?.value === null || isNaN(Number(newValue?.value))
            ? 0
            : Number(newValue.value);
        updates.quantity = qVal;
        updates.unit = newValue?.unit || "no's";
      } else if (field === 'gst') {
        const gVal =
          newValue?.rate === '' || newValue?.rate === null || isNaN(Number(newValue?.rate))
            ? 0
            : Number(newValue.rate);
        updates.gstRate = gVal;
        updates.isGSTInvoice = Boolean(newValue?.isGSTInvoice);
      } else if (field === 'sku') {
        updates.sku = newValue || existing.sku;
      }

      const mergedRecord: PurchaseRecord = { ...existing, ...updates };
      const subTotal = (Number(mergedRecord.unitPrice) || 0) * (Number(mergedRecord.quantity) || 0);
      const effectiveGstRate = mergedRecord.isGSTInvoice ? (Number(mergedRecord.gstRate) || 0) : 0;
      const gstAmount = (subTotal * effectiveGstRate) / 100;
      mergedRecord.totalPrice = subTotal;
      mergedRecord.gstAmount = gstAmount;
      mergedRecord.netAmount = subTotal + gstAmount;

      updatePurchase(id, mergedRecord);
      refreshSavedMaterials();

      if (supabaseService.getClient()) {
        void supabaseService.updatePurchase(id, mergedRecord).then((res) => {
          if (!res.success && res.error) {
            setDbSyncStatus((prev) => ({ ...prev, lastError: res.error || null }));
          }
        });
      }
    },
    [refreshSavedMaterials]
  );

  // ---------------------------------------------------------------------------
  // Delete saved record (with safe photo cleanup + Supabase delete)
  // ---------------------------------------------------------------------------
  const deleteMaterial = useCallback(
    async (id: string) => {
      const allPurchases = getPurchases();
      const target = allPurchases.find((p) => p.id === id);
      if (target?.photoUrl && target.photoUrl.startsWith('idb://photos/')) {
        const isShared = allPurchases.some((p) => p.id !== id && p.photoUrl === target.photoUrl);
        if (!isShared) {
          try {
            await deletePhoto(target.photoUrl);
          } catch (e) {
            console.warn('Error deleting photo from storage:', e);
          }
        }
      }

      deletePurchase(id);
      removeSyncedId(id);
      refreshSavedMaterials();

      if (supabaseService.getClient()) {
        const delRes = await supabaseService.deletePurchase(id);
        const stats = await supabaseService.getDatabaseStats();
        setDbSyncStatus((prev) => ({
          ...prev,
          configured: stats.configured,
          connected: stats.connected,
          remoteInvoicesCount: stats.invoicesCount,
          remotePurchasesCount: stats.purchasesCount,
          remoteMaterialsCount: stats.materialsCount,
          lastSyncedAt: new Date().toISOString(),
          lastError: delRes.error || stats.error || null,
        }));
      }
    },
    [refreshSavedMaterials]
  );

  // ---------------------------------------------------------------------------
  // Duplicate saved record
  // ---------------------------------------------------------------------------
  const duplicateMaterial = useCallback(
    (id: string) => {
      const existing = getPurchases().find((p) => p.id === id);
      if (!existing) return;

      const clone: PurchaseRecord = {
        ...existing,
        id: `pur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: `CPY-${Date.now().toString().slice(-5)}`,
        createdAt: new Date().toISOString(),
      };
      addPurchase(clone);
      refreshSavedMaterials();
      onPurchaseAdded?.(clone);

      if (supabaseService.getClient()) {
        void supabaseService.addPurchase(clone).then((res) => {
          if (res.success) {
            markIdsSynced([clone.id]);
          } else if (res.error) {
            setDbSyncStatus((prev) => ({ ...prev, lastError: res.error || null }));
          }
        });
      }
    },
    [refreshSavedMaterials, onPurchaseAdded]
  );

  return {
    materials: savedMaterials,
    savedMaterials,
    draftMaterials: [] as Material[], // Always empty; drafts only live in active review modal
    isLoading,
    dbSyncStatus,
    syncNow: () => syncWithSupabase(true),
    refreshSavedMaterials,
    confirmMaterials,
    addManualMaterial,
    updateMaterialField,
    deleteMaterial,
    duplicateMaterial,
    commitToPurchases: () => {},
    commitAllToPurchases: () => {},
    clearAllDrafts: () => {},
  };
};
