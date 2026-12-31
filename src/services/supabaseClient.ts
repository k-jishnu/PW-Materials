// src/services/supabaseClient.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PurchaseRecord, Material, SupabaseConfig } from '@/types';
import { getPhoto } from './localPhotoStorage';

const SUPABASE_STORAGE_KEY = 'pw_materials_supabase_config';
const LOCAL_PURCHASES_KEY = 'pw_materials_local_purchases';
const LOCAL_MATERIALS_KEY = 'pw_materials_local_draft_materials';

export interface VerifiedBillMeta {
  extractedGrandTotal?: number | null;
  extractedSubtotal?: number | null;
  extractedTaxAmount?: number | null;
  notes?: string;
  documentType?: 'material_photo' | 'invoice' | 'receipt' | 'unknown';
}

export function extractUniqueMaterialNames(names: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

class SupabaseService {
  private client: SupabaseClient | null = null;
  private config: SupabaseConfig;
  private signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

  constructor() {
    this.config = this.loadConfig();
    this.initClient();
  }

  public getConfig(): SupabaseConfig {
    return { ...this.config };
  }

  public getClient(): SupabaseClient | null {
    return this.client;
  }

  public saveConfig(newConfig: Partial<SupabaseConfig>): void {
    this.config = { ...this.config, ...newConfig };
    try {
      localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify(this.config));
    } catch {
      // Ignore
    }
    this.initClient();
  }

  private loadConfig(): SupabaseConfig {
    // 1. Check environment variables first (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY)
    const envUrl = (import.meta as any).env?.VITE_SUPABASE_URL || '';
    const envKey =
      (import.meta as any).env?.VITE_SUPABASE_ANON_KEY ||
      (import.meta as any).env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
      '';

    try {
      const stored = localStorage.getItem(SUPABASE_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        const storedValid = !this.isPlaceholderConfig(parsed.url || '', parsed.anonKey || '');
        if (storedValid) {
          return {
            url: parsed.url,
            anonKey: parsed.anonKey,
            isConnected: false,
          };
        }
      }
    } catch {
      // Ignore
    }

    return {
      url: envUrl,
      anonKey: envKey,
      isConnected: false,
    };
  }

  private isPlaceholderConfig(url: string, anonKey: string): boolean {
    const trimmedUrl = url.trim().toLowerCase();
    const trimmedKey = anonKey.trim().toLowerCase();
    if (!trimmedUrl || !trimmedKey) return true;

    const placeholderUrlPatterns = [
      'your-project-id.supabase.co',
      'your-project.supabase.co',
      'your_project',
      'example.supabase.co',
      'placeholder',
    ];
    const placeholderKeyPatterns = [
      'your-supabase-anon',
      'your_supabase_anon',
      'your-anon-key',
      'placeholder',
    ];

    if (placeholderUrlPatterns.some((pattern) => trimmedUrl.includes(pattern))) {
      return true;
    }
    if (placeholderKeyPatterns.some((pattern) => trimmedKey.includes(pattern))) {
      return true;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return true;
      }
    } catch {
      return true;
    }

    return false;
  }

  private initClient(): void {
    if (!this.isPlaceholderConfig(this.config.url, this.config.anonKey)) {
      try {
        const isOAuthPopupCallback =
          typeof window !== 'undefined' &&
          window.location.pathname.startsWith('/auth/callback') &&
          Boolean(window.opener && window.opener !== window);

        this.client = createClient(this.config.url, this.config.anonKey, {
          auth: {
            detectSessionInUrl: !isOAuthPopupCallback,
            persistSession: true,
            autoRefreshToken: true,
            flowType: 'pkce',
          },
        });
        this.config.isConnected = true;
      } catch (e) {
        console.error('Supabase init error:', e);
        this.client = null;
        this.config.isConnected = false;
      }
    } else {
      this.client = null;
      this.config.isConnected = false;
    }
  }

  public async testConnection(): Promise<{ success: boolean; message: string }> {
    if (!this.client) {
      return {
        success: false,
        message: 'Supabase URL or Anon Key is missing. Using local persistent storage.',
      };
    }
    try {
      // First check invoices table
      const { error: invErr } = await this.client.from('invoices').select('id').limit(1);
      if (!invErr || invErr.code === 'PGRST116') {
        return { success: true, message: 'Connected successfully to Supabase (invoices schema active)!' };
      }

      // Check purchases fallback
      const { error } = await this.client.from('purchases').select('id').limit(1);
      if (error && error.code !== 'PGRST116') {
        return { success: false, message: error.message };
      }
      return { success: true, message: 'Connected successfully to Supabase!' };
    } catch (e: any) {
      return { success: false, message: e.message || 'Connection failed' };
    }
  }

  /**
   * Uploads an invoice document/image to the Supabase Storage bucket 'invoices'
   */
  public async uploadInvoiceImage(base64Data: string, filename?: string): Promise<string | null> {
    if (!this.client || !base64Data || !base64Data.startsWith('data:')) return null;

    try {
      const mimeMatch = base64Data.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      const cleanBase64 = base64Data.replace(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,/, '');

      const byteCharacters = atob(cleanBase64);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: mimeType });

      const ext = mimeType.includes('pdf') ? 'pdf' : mimeType.includes('png') ? 'png' : 'jpg';
      const safeFilename = filename
        ? filename.replace(/[^a-zA-Z0-9._-]/g, '_')
        : `invoice_${Date.now()}.${ext}`;

      const storagePath = `uploads/${Date.now()}_${safeFilename}`;

      const { data, error } = await this.client.storage
        .from('invoices')
        .upload(storagePath, blob, {
          contentType: mimeType,
          upsert: true,
        });

      if (error) {
        console.warn('[Supabase Storage] Notice:', error.message);
        return null;
      }

      return data.path;
    } catch (err: any) {
      console.warn('[Supabase Storage] Upload error:', err.message);
      return null;
    }
  }

  /**
   * Resolves a remote Supabase Storage path (e.g. "uploads/...") into a temporary signed URL.
   */
  public async getSignedPhotoUrl(storagePath: string): Promise<string | null> {
    if (!storagePath) return null;
    if (storagePath.startsWith('data:') || storagePath.startsWith('http://') || storagePath.startsWith('https://')) {
      return storagePath;
    }
    if (storagePath.startsWith('idb://') || !this.client) {
      return null;
    }

    const cached = this.signedUrlCache.get(storagePath);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.url;
    }

    try {
      const { data, error } = await this.client.storage
        .from('invoices')
        .createSignedUrl(storagePath, 2700); // 45 minutes

      if (!error && data?.signedUrl) {
        this.signedUrlCache.set(storagePath, {
          url: data.signedUrl,
          expiresAt: Date.now() + 35 * 60 * 1000,
        });
        return data.signedUrl;
      }
    } catch (err: any) {
      console.warn('[Supabase Storage] Signed URL error:', err?.message);
    }
    return null;
  }

  private toDbPurchaseRow(
    record: PurchaseRecord,
    options: { includeProject?: boolean; includeInvoiceNumber?: boolean } = {}
  ): Record<string, any> {
    const { includeProject = true, includeInvoiceNumber = true } = options;
    const row: Record<string, any> = {
      id: record.id,
      date: record.date || new Date().toISOString().split('T')[0],
      item: (record.item || 'Material').trim(),
      sku: record.sku || null,
      vendor: (record.vendor || 'Unknown Vendor').trim(),
      company: record.company || null,
      quantity: Number(record.quantity) || 0,
      unit: record.unit || "no's",
      unit_price: Number(record.unitPrice) || 0,
      total_price: Number(record.totalPrice) || 0,
      gst_rate: Number(record.gstRate) || 0,
      gst_amount: Number(record.gstAmount) || 0,
      net_amount: Number(record.netAmount) || 0,
      is_gst_invoice: Boolean(record.isGSTInvoice),
      photo_url: record.photoUrl || null,
      ai_recognized: Boolean(record.aiRecognized),
      confidence_average: Number(record.confidenceAverage ?? 1.0),
      created_at: record.createdAt || new Date().toISOString(),
    };
    if (includeProject && record.project !== undefined) {
      row.project = record.project || null;
    }
    if (includeInvoiceNumber && record.invoiceNumber) {
      row.invoice_number = record.invoiceNumber;
    }
    return row;
  }

  private async writePurchaseRow(
    mode: 'insert' | 'update',
    record: PurchaseRecord,
    photoToPersist?: string
  ): Promise<{ error: any }> {
    if (!this.client) return { error: null };
    const effectiveRecord: PurchaseRecord = { ...record, photoUrl: photoToPersist ?? record.photoUrl };

    let includeProject = true;
    let includeInvoiceNumber = Boolean(effectiveRecord.invoiceNumber);

    for (let attempt = 0; attempt < 3; attempt++) {
      const payload = this.toDbPurchaseRow(effectiveRecord, { includeProject, includeInvoiceNumber });
      const res =
        mode === 'insert'
          ? await this.client.from('purchases').insert([payload])
          : await this.client.from('purchases').update(payload).eq('id', effectiveRecord.id);

      if (!res.error) return { error: null };
      const msg = res.error.message || '';
      if (includeInvoiceNumber && /invoice_number/i.test(msg)) {
        includeInvoiceNumber = false;
        continue;
      }
      if (includeProject && /project/i.test(msg)) {
        includeProject = false;
        continue;
      }
      return { error: res.error };
    }
    return { error: null };
  }

  private fromDbPurchaseRow(row: any): PurchaseRecord {
    const quantity = Number(row.quantity) || 0;
    const unitPrice = Number(row.unit_price ?? row.unitPrice) || 0;
    const totalPrice = Number(row.total_price ?? row.totalPrice ?? unitPrice * quantity) || 0;
    const gstRate = Number(row.gst_rate ?? row.gstRate) || 0;
    const gstAmount = Number(row.gst_amount ?? row.gstAmount) || 0;
    const netAmount = Number(row.net_amount ?? row.netAmount ?? totalPrice + gstAmount) || 0;

    return {
      id: String(row.id),
      date: row.date || new Date().toISOString().split('T')[0],
      item: row.item || '',
      sku: row.sku || `PUR-${String(row.id).slice(-6)}`,
      vendor: row.vendor === 'Unknown Vendor' ? '' : (row.vendor || ''),
      company: row.company || '',
      project: row.project || undefined,
      quantity,
      unit: row.unit || "no's",
      unitPrice,
      totalPrice,
      gstRate,
      gstAmount,
      netAmount,
      isGSTInvoice: Boolean(row.is_gst_invoice ?? row.isGSTInvoice),
      photoUrl: row.photo_url ?? row.photoUrl ?? undefined,
      aiRecognized: Boolean(row.ai_recognized ?? row.aiRecognized),
      confidenceAverage: Number(row.confidence_average ?? row.confidenceAverage ?? 1.0),
      createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
      invoiceNumber: row.invoice_number ?? row.invoiceNumber ?? undefined,
    };
  }

  /**
   * Queries ONLY Supabase public.purchases (returns null when unconfigured or query fails, [] when empty)
   */
  public async getRemotePurchasesOnly(): Promise<PurchaseRecord[] | null> {
    if (!this.client) return null;

    try {
      const { data, error } = await this.client
        .from('purchases')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        console.warn('Purchases table query notice:', error.message);
        return null;
      }

      return (data || []).map((row) => this.fromDbPurchaseRow(row));
    } catch (e) {
      console.warn('Purchases table query notice:', e);
      return null;
    }
  }

  /**
   * Loads purchases from Supabase purchases table (with invoices/local fallback)
   */
  public async getPurchases(): Promise<PurchaseRecord[]> {
    const remote = await this.getRemotePurchasesOnly();
    if (remote && remote.length > 0) {
      return remote;
    }

    // 3. Local storage fallback for offline resilience
    return this.getLocalPurchases();
  }

  public getLocalPurchases(): PurchaseRecord[] {
    try {
      const local = localStorage.getItem(LOCAL_PURCHASES_KEY);
      if (local) {
        const parsed: PurchaseRecord[] = JSON.parse(local);
        return parsed.filter((r) => !r.id.startsWith('pur-10'));
      }
    } catch {
      // Ignore
    }
    return [];
  }

  /**
   * Returns live Supabase connection & row counts across tables
   */
  public async getDatabaseStats(): Promise<{
    configured: boolean;
    connected: boolean;
    purchasesCount: number;
    materialsCount: number;
    invoicesCount: number;
    error?: string;
  }> {
    if (!this.client) {
      return {
        configured: false,
        connected: false,
        purchasesCount: 0,
        materialsCount: 0,
        invoicesCount: 0,
        error: 'Supabase client is not configured.',
      };
    }

    try {
      const [purRes, matRes, invRes] = await Promise.all([
        this.client.from('purchases').select('id', { count: 'exact', head: true }),
        this.client.from('materials').select('id', { count: 'exact', head: true }),
        this.client.from('invoices').select('id', { count: 'exact', head: true }),
      ]);

      const firstErr = purRes.error || matRes.error || invRes.error;
      if (firstErr) {
        return {
          configured: true,
          connected: false,
          purchasesCount: purRes.count ?? 0,
          materialsCount: matRes.count ?? 0,
          invoicesCount: invRes.count ?? 0,
          error: firstErr.message,
        };
      }

      return {
        configured: true,
        connected: true,
        purchasesCount: purRes.count ?? 0,
        materialsCount: matRes.count ?? 0,
        invoicesCount: invRes.count ?? 0,
      };
    } catch (err: any) {
      return {
        configured: true,
        connected: false,
        purchasesCount: 0,
        materialsCount: 0,
        invoicesCount: 0,
        error: err?.message || 'Unable to query database.',
      };
    }
  }

  /**
   * Saves ONLY unique, trimmed material names into public.materials.
   * Never writes invoice rows, quantities, vendors, or prices into materials.
   */
  public async syncUniqueMaterialNames(
    rawNames: Array<string | null | undefined>
  ): Promise<{ insertedCount: number; error?: string }> {
    const uniqueNames = extractUniqueMaterialNames(rawNames);
    if (!this.client || uniqueNames.length === 0) {
      return { insertedCount: 0 };
    }

    try {
      const { data: existingRows, error: fetchErr } = await this.client
        .from('materials')
        .select('name');

      if (fetchErr) {
        return { insertedCount: 0, error: `materials: ${fetchErr.message}` };
      }

      const existingSet = new Set(
        (existingRows || [])
          .map((row: any) => (typeof row?.name === 'string' ? row.name.replace(/\s+/g, ' ').trim().toLowerCase() : ''))
          .filter(Boolean)
      );

      const missingNames = uniqueNames.filter((name) => !existingSet.has(name.toLowerCase()));
      if (missingNames.length === 0) {
        return { insertedCount: 0 };
      }

      const rowsToInsert = missingNames.map((name) => ({ name }));
      const { error: insertErr } = await this.client.from('materials').insert(rowsToInsert);

      if (insertErr && insertErr.code !== '23505') {
        // Fallback: insert one-by-one so partial duplicates don't fail the whole batch
        let insertedCount = 0;
        let lastErr: string | undefined;
        for (const name of missingNames) {
          const singleRes = await this.client.from('materials').insert([{ name }]);
          if (!singleRes.error) {
            insertedCount++;
          } else if (singleRes.error.code !== '23505') {
            lastErr = `materials: ${singleRes.error.message}`;
          }
        }
        return { insertedCount, error: lastErr };
      }

      return { insertedCount: missingNames.length };
    } catch (err: any) {
      return { insertedCount: 0, error: `materials: ${err?.message || 'Failed to sync material names.'}` };
    }
  }

  /**
   * Saves a verified bill submission strictly across the 3 data tables:
   *  1. Upload bill image ONCE to Supabase Storage ('invoices' bucket) if configured.
   *  2. Insert ONE record into public.invoices.
   *  3. Insert verified line items into public.purchases.
   *  4. Insert ONLY unique, trimmed material names into public.materials.
   */
  public async saveVerifiedBill(
    records: PurchaseRecord[],
    rawPhotoDataUrl?: string | null,
    billMeta?: VerifiedBillMeta
  ): Promise<{
    success: boolean;
    error?: string;
    storagePath?: string | null;
    invoiceId?: string | null;
    uniqueMaterialsInserted?: number;
    purchasesSaved?: number;
  }> {
    if (records.length === 0) {
      return { success: true, uniqueMaterialsInserted: 0, purchasesSaved: 0 };
    }

    // 1. Save to local storage cache first for offline resilience
    const current = this.getLocalPurchases();
    const incomingIds = new Set(records.map((r) => r.id));
    this.savePurchasesLocally([...records, ...current.filter((r) => !incomingIds.has(r.id))]);

    if (!this.client) {
      return {
        success: true,
        uniqueMaterialsInserted: 0,
        purchasesSaved: records.length,
      };
    }

    const syncErrors: string[] = [];
    let storagePath: string | null = null;
    let invoiceId: string | null = null;

    try {
      // Upload bill image ONCE (never duplicated per line item)
      const firstPhoto = rawPhotoDataUrl || records.find((r) => r.photoUrl)?.photoUrl;
      if (firstPhoto && firstPhoto.startsWith('data:')) {
        storagePath = await this.uploadInvoiceImage(firstPhoto);
      } else if (firstPhoto && firstPhoto.startsWith('idb://photos/')) {
        const storedRec = await getPhoto(firstPhoto);
        if (storedRec?.data?.startsWith('data:')) {
          storagePath = await this.uploadInvoiceImage(storedRec.data, storedRec.fileName);
        }
      } else if (firstPhoto && firstPhoto.startsWith('uploads/')) {
        storagePath = firstPhoto;
      }

      let ownerId: string | null = null;
      try {
        const { data: { user } } = await this.client.auth.getUser();
        ownerId = user?.id || null;
      } catch {
        ownerId = null;
      }

      const primary = records[0];
      const computedSubtotal = Math.round(records.reduce((sum, r) => sum + (Number(r.totalPrice) || 0), 0) * 100) / 100;
      const computedTax = Math.round(records.reduce((sum, r) => sum + (Number(r.gstAmount) || 0), 0) * 100) / 100;
      const computedNet = Math.round(records.reduce((sum, r) => sum + (Number(r.netAmount) || 0), 0) * 100) / 100;

      const invoiceRef =
        records.find((r) => r.invoiceNumber && r.invoiceNumber.trim())?.invoiceNumber?.trim() ||
        `INV-${primary.id.slice(-6)}`;

      const invoiceUUID = crypto.randomUUID();
      const { error: invError } = await this.client.from('invoices').insert([
        {
          id: invoiceUUID,
          owner_id: ownerId,
          supplier_name: (primary.vendor || '').trim() || null,
          invoice_number: invoiceRef,
          invoice_date: primary.date || new Date().toISOString().split('T')[0],
          currency: 'INR',
          subtotal: computedSubtotal > 0 ? computedSubtotal : (billMeta?.extractedSubtotal ?? 0),
          tax_amount: computedTax > 0 ? computedTax : (billMeta?.extractedTaxAmount ?? 0),
          total_amount: computedNet > 0 ? computedNet : (billMeta?.extractedGrandTotal ?? 0),
          storage_path: storagePath || (primary.photoUrl && !primary.photoUrl.startsWith('data:') ? primary.photoUrl : null),
          notes: billMeta?.notes || null,
          extraction_status: 'confirmed',
        },
      ]);

      if (invError) {
        syncErrors.push(`invoices: ${invError.message}`);
      } else {
        invoiceId = invoiceUUID;
      }

      // Insert verified purchase rows into public.purchases
      let purchasesSaved = 0;
      for (const rec of records) {
        const photoToPersist = storagePath || rec.photoUrl;
        const enrichedRec: PurchaseRecord = {
          ...rec,
          invoiceNumber: rec.invoiceNumber || invoiceRef,
          photoUrl: photoToPersist,
        };
        const { error: purErr } = await this.writePurchaseRow('insert', enrichedRec, photoToPersist);
        if (!purErr || purErr.code === '23505') {
          purchasesSaved++;
        } else {
          syncErrors.push(`purchases: ${purErr.message}`);
        }
      }

      // Insert ONLY unique, trimmed material names into public.materials
      const matRes = await this.syncUniqueMaterialNames(records.map((r) => r.item));
      if (matRes.error) {
        syncErrors.push(matRes.error);
      }

      if (syncErrors.length > 0) {
        return {
          success: false,
          error: syncErrors.join(' | '),
          storagePath,
          invoiceId,
          uniqueMaterialsInserted: matRes.insertedCount,
          purchasesSaved,
        };
      }

      return {
        success: true,
        storagePath,
        invoiceId,
        uniqueMaterialsInserted: matRes.insertedCount,
        purchasesSaved,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Supabase request failed.',
        storagePath,
        invoiceId,
      };
    }
  }

  /**
   * Directly inserts a unique material name into public.materials
   * and records the purchase row in public.purchases.
   */
  public async insertMaterial(materialData: {
    name: string;
    sku?: string;
    vendor: string;
    company?: string;
    price: number;
    quantity: number;
    unit?: string;
    gstRate?: number;
    isGSTInvoice?: boolean;
    invoiceNumber?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    const cleanName = (materialData.name || '').replace(/\s+/g, ' ').trim();
    if (!cleanName) {
      return { success: false, error: 'Material Description / Name is required.' };
    }
    if (materialData.price < 0) {
      return { success: false, error: 'Price cannot be negative.' };
    }
    if (materialData.quantity <= 0) {
      return { success: false, error: 'Quantity must be greater than zero.' };
    }

    const sku = materialData.sku?.trim() || `MAN-${Date.now().toString().slice(-6)}`;
    const subTotal = materialData.price * materialData.quantity;
    const isGST = Boolean(materialData.isGSTInvoice);
    const rate = isGST ? Number(materialData.gstRate ?? 18) : 0;
    const gstAmount = (subTotal * rate) / 100;
    const netAmount = subTotal + gstAmount;

    if (!this.client) {
      return {
        success: false,
        error: 'Supabase client is not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
      };
    }

    try {
      const matSync = await this.syncUniqueMaterialNames([cleanName]);
      if (matSync.error) {
        return { success: false, error: matSync.error };
      }

      const purchaseRecord: PurchaseRecord = {
        id: `pur-${Date.now()}`,
        date: new Date().toISOString().split('T')[0],
        item: cleanName,
        sku,
        vendor: materialData.vendor?.trim() || '',
        company: materialData.company?.trim() || '',
        quantity: materialData.quantity,
        unit: materialData.unit || "no's",
        unitPrice: materialData.price,
        totalPrice: subTotal,
        gstRate: rate,
        gstAmount,
        netAmount,
        isGSTInvoice: isGST,
        aiRecognized: false,
        confidenceAverage: 1.0,
        createdAt: new Date().toISOString(),
        invoiceNumber: materialData.invoiceNumber?.trim() || undefined,
      };

      const { error: purError } = await this.writePurchaseRow('insert', purchaseRecord);
      if (purError && purError.code !== '23505') {
        console.warn('Notice: purchases sync error:', purError.message);
      }

      const localPurchases = this.getLocalPurchases();
      this.savePurchasesLocally([
        purchaseRecord,
        ...localPurchases.filter((p) => p.id !== purchaseRecord.id),
      ]);

      return { success: true, data: { name: cleanName } };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to connect to Supabase.' };
    }
  }

  /**
   * Fetches unique material names from the Supabase 'materials' table
   */
  public async getMaterials(): Promise<any[]> {
    if (this.client) {
      try {
        const { data, error } = await this.client
          .from('materials')
          .select('id, name')
          .order('name', { ascending: true });

        if (!error && data) {
          return data;
        }
      } catch (err: any) {
        console.warn('Error fetching materials from Supabase:', err.message);
      }
    }
    return [];
  }

  /**
   * Adds a single purchase record to Supabase (purchases + unique name in materials)
   * and local storage. For multi-line bills, use saveVerifiedBill() so only one invoice row is written.
   */
  public async addPurchase(
    record: PurchaseRecord,
    materialSource?: Material
  ): Promise<{ success: boolean; error?: string; storagePath?: string | null }> {
    const current = this.getLocalPurchases();
    const updated = [record, ...current.filter((r) => r.id !== record.id)];
    this.savePurchasesLocally(updated);

    if (!this.client) {
      return { success: true };
    }

    try {
      let storagePath: string | null = null;
      const candidatePhoto = materialSource?.photoUrl || record.photoUrl;
      if (candidatePhoto && candidatePhoto.startsWith('data:')) {
        storagePath = await this.uploadInvoiceImage(candidatePhoto);
      } else if (candidatePhoto && candidatePhoto.startsWith('idb://photos/')) {
        const storedRec = await getPhoto(candidatePhoto);
        if (storedRec?.data?.startsWith('data:')) {
          storagePath = await this.uploadInvoiceImage(storedRec.data, storedRec.fileName);
        }
      } else if (candidatePhoto && candidatePhoto.startsWith('uploads/')) {
        storagePath = candidatePhoto;
      }

      const photoToPersist = storagePath || record.photoUrl;
      const syncErrors: string[] = [];

      const { data: existingPur } = await this.client
        .from('purchases')
        .select('id')
        .eq('id', record.id)
        .maybeSingle();

      const writeRes = await this.writePurchaseRow(
        existingPur ? 'update' : 'insert',
        record,
        photoToPersist
      );
      if (writeRes.error && writeRes.error.code !== '23505') {
        syncErrors.push(`purchases: ${writeRes.error.message}`);
      }

      const matRes = await this.syncUniqueMaterialNames([record.item]);
      if (matRes.error) {
        syncErrors.push(matRes.error);
      }

      if (syncErrors.length > 0) {
        return { success: false, error: syncErrors.join(' | '), storagePath };
      }

      return { success: true, storagePath };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Supabase request failed.' };
    }
  }

  /**
   * Updates an existing purchase record in Supabase (ensuring any new name is added to materials)
   */
  public async updatePurchase(
    id: string,
    record: PurchaseRecord
  ): Promise<{ success: boolean; error?: string }> {
    const current = this.getLocalPurchases();
    const updated = current.map((r) => (r.id === id ? record : r));
    this.savePurchasesLocally(updated);

    if (!this.client) return { success: true };

    try {
      const { error: purErr } = await this.writePurchaseRow('update', { ...record, id });
      await this.syncUniqueMaterialNames([record.item]);

      if (purErr) {
        return { success: false, error: purErr.message };
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update record in Supabase.' };
    }
  }

  /**
   * Syncs any local-only records up to Supabase and returns the synced count
   */
  public async syncLocalRecordsToSupabase(
    localRecords: PurchaseRecord[]
  ): Promise<{ syncedCount: number; error?: string }> {
    if (!this.client || localRecords.length === 0) {
      return { syncedCount: 0 };
    }

    try {
      const { data: existingRows, error: fetchErr } = await this.client
        .from('purchases')
        .select('id');

      if (fetchErr) {
        return { syncedCount: 0, error: fetchErr.message };
      }

      const existingIds = new Set((existingRows || []).map((r: any) => String(r.id)));
      const missing = localRecords.filter((r) => !existingIds.has(r.id));

      let syncedCount = 0;
      let lastError: string | undefined;

      for (const rec of missing) {
        const res = await this.addPurchase(rec);
        if (res.success) {
          syncedCount++;
        } else if (res.error) {
          lastError = res.error;
        }
      }

      // Ensure unique material names from all synced records exist in public.materials
      if (missing.length > 0) {
        const matRes = await this.syncUniqueMaterialNames(missing.map((r) => r.item));
        if (matRes.error && !lastError) {
          lastError = matRes.error;
        }
      }

      return { syncedCount, error: lastError };
    } catch (err: any) {
      return { syncedCount: 0, error: err?.message || 'Sync to Supabase failed.' };
    }
  }

  /**
   * Deletes a single purchase row from public.purchases.
   * Shared unique names in public.materials are intentionally preserved.
   */
  public async deletePurchase(id: string): Promise<{ success: boolean; error?: string }> {
    const current = this.getLocalPurchases();
    const filtered = current.filter((r) => r.id !== id);
    this.savePurchasesLocally(filtered);

    if (this.client) {
      try {
        const { error: purErr } = await this.client.from('purchases').delete().eq('id', id);
        if (purErr) {
          return { success: false, error: purErr.message };
        }
      } catch (e: any) {
        console.error('Supabase delete error:', e);
        return { success: false, error: e?.message || 'Failed to delete from Supabase.' };
      }
    }
    return { success: true };
  }

  public savePurchasesLocally(records: PurchaseRecord[]): void {
    try {
      localStorage.setItem(LOCAL_PURCHASES_KEY, JSON.stringify(records));
    } catch {
      // Ignore
    }
  }

  // Draft Materials operations
  public getDraftMaterials(): Material[] {
    try {
      const stored = localStorage.getItem(LOCAL_MATERIALS_KEY);
      if (stored) return JSON.parse(stored);
    } catch {
      // Ignore
    }
    return [];
  }

  public saveDraftMaterials(materials: Material[]): void {
    try {
      localStorage.setItem(LOCAL_MATERIALS_KEY, JSON.stringify(materials));
    } catch {
      // Ignore
    }
  }

  public getSupabaseSQLSchema(): string {
    return `-- ==============================================================================
-- PW Materials: 4-Table Supabase PostgreSQL Schema
-- Tables: profiles, invoices, purchases, materials
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Invoices Table: Stores uploaded bill files and bill-level totals
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  supplier_name TEXT,
  invoice_number TEXT,
  invoice_date DATE DEFAULT CURRENT_DATE,
  due_date DATE,
  currency TEXT DEFAULT 'INR' NOT NULL,
  subtotal NUMERIC(12, 2) DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(12, 2) DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes TEXT,
  storage_path TEXT,
  original_filename TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (extraction_status IN ('pending', 'extracted', 'confirmed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 2. Materials Table: Unique, trimmed material names ONLY
CREATE TABLE IF NOT EXISTS public.materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. Purchases Table: Verified line entries (vendor, date, qty, rate, amount, invoice ref)
CREATE TABLE IF NOT EXISTS public.purchases (
  id TEXT PRIMARY KEY,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  item TEXT NOT NULL,
  sku TEXT,
  vendor TEXT NOT NULL,
  company TEXT,
  project TEXT,
  invoice_number TEXT,
  quantity NUMERIC NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT DEFAULT 'no''s',
  unit_price NUMERIC NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_price NUMERIC NOT NULL DEFAULT 0 CHECK (total_price >= 0),
  gst_rate NUMERIC DEFAULT 18,
  gst_amount NUMERIC DEFAULT 0,
  net_amount NUMERIC NOT NULL DEFAULT 0 CHECK (net_amount >= 0),
  is_gst_invoice BOOLEAN DEFAULT true,
  photo_url TEXT,
  ai_recognized BOOLEAN DEFAULT false,
  confidence_average NUMERIC DEFAULT 1.0,
  created_at TIMESTAMPTZ DEFAULT timezone('utc'::text, now())
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_invoices_date ON public.invoices(invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_supplier ON public.invoices(supplier_name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_materials_unique_lower_name ON public.materials (LOWER(TRIM(name)));

-- Row Level Security
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow select invoices" ON public.invoices FOR SELECT USING (true);
CREATE POLICY "Allow insert invoices" ON public.invoices FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow select materials" ON public.materials FOR SELECT USING (true);
CREATE POLICY "Allow insert materials" ON public.materials FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow select purchases" ON public.purchases FOR SELECT USING (true);
CREATE POLICY "Allow insert purchases" ON public.purchases FOR INSERT WITH CHECK (true);
`;
  }
}

export const supabaseService = new SupabaseService();
