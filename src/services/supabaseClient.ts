// src/services/supabaseClient.ts
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { PurchaseRecord, Material, SupabaseConfig } from '@/types';
import { getPhoto } from './localPhotoStorage';

const SUPABASE_STORAGE_KEY = 'pw_materials_supabase_config';
const LOCAL_PURCHASES_KEY = 'pw_materials_local_purchases';
const LOCAL_MATERIALS_KEY = 'pw_materials_local_draft_materials';

const DEFAULT_CONFIG: SupabaseConfig = {
  url: '',
  anonKey: '',
  isConnected: false,
};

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

  private toDbPurchaseRow(record: PurchaseRecord, includeProject = true): Record<string, any> {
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
    return row;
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
    };
  }

  /**
   * Queries ONLY Supabase (returns null when unconfigured or query fails, [] when DB is genuinely empty)
   */
  public async getRemotePurchasesOnly(): Promise<PurchaseRecord[] | null> {
    if (!this.client) return null;

    // 1. Primary flat ledger: public.purchases
    try {
      const { data, error } = await this.client
        .from('purchases')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error) {
        if (data && data.length > 0) {
          return data.map((row) => this.fromDbPurchaseRow(row));
        }
        // Check normalized invoices fallback before returning []
      } else {
        console.warn('Purchases table query notice:', error.message);
      }
    } catch (e) {
      console.warn('Purchases table query notice:', e);
    }

    // 2. Secondary normalized fallback: invoices joined with invoice_items
    try {
      const { data: invoicesData, error: invErr } = await this.client
        .from('invoices')
        .select('*, invoice_items(*)')
        .order('invoice_date', { ascending: false });

      if (invErr) {
        return null;
      }

      if (invoicesData && invoicesData.length > 0) {
        const records: PurchaseRecord[] = [];
        for (const inv of invoicesData) {
          const items = inv.invoice_items || [];
          if (items.length > 0) {
            for (const it of items) {
              const sub = (Number(it.unit_price) || 0) * (Number(it.quantity) || 1);
              const gst = Number(it.tax_amount) || 0;
              records.push({
                id: it.id || `pur-${Date.now()}`,
                date: inv.invoice_date || new Date().toISOString().split('T')[0],
                item: it.item_name,
                sku: `INV-${(inv.invoice_number || 'DOC').replace(/[^a-zA-Z0-9]/g, '')}`,
                vendor: inv.supplier_name === 'Unknown Vendor' ? '' : (inv.supplier_name || ''),
                company: '',
                quantity: Number(it.quantity) || 1,
                unit: it.unit || "no's",
                unitPrice: Number(it.unit_price) || 0,
                totalPrice: sub,
                gstRate: sub > 0 && gst > 0 ? Math.round((gst / sub) * 100) : 0,
                gstAmount: gst,
                netAmount: sub + gst,
                isGSTInvoice: gst > 0,
                photoUrl: inv.storage_path || undefined,
                aiRecognized: true,
                confidenceAverage: Number(it.confidence_score) || 0.95,
                createdAt: inv.created_at || new Date().toISOString(),
              });
            }
          }
        }
        return records;
      }

      return [];
    } catch (e) {
      console.warn('Invoices table fallback notice:', e);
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
   * Directly inserts a confirmed material into the Supabase 'materials' table,
   * while also syncing to purchases and local cache.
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
    description?: string;
    category?: string;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    if (!materialData.name || !materialData.name.trim()) {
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
      let ownerId: string | null = null;
      try {
        const { data: { user } } = await this.client.auth.getUser();
        ownerId = user?.id || null;
      } catch {
        ownerId = null;
      }

      const { data: matRecord, error: matError } = await this.client
        .from('materials')
        .insert([
          {
            owner_id: ownerId,
            sku,
            name: materialData.name.trim(),
            normalized_name: materialData.name.toLowerCase().trim(),
            description: materialData.description || null,
            default_unit: materialData.unit || "no's",
            standard_price: materialData.price,
            category: materialData.category || 'General',
          },
        ])
        .select()
        .single();

      if (matError) {
        console.error('[Supabase Insert Error]:', matError);
        return { success: false, error: matError.message || 'Database error inserting material.' };
      }

      const purchaseRecord: PurchaseRecord = {
        id: `pur-${Date.now()}`,
        date: new Date().toISOString().split('T')[0],
        item: materialData.name.trim(),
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
      };

      const { error: purError } = await this.client
        .from('purchases')
        .insert([this.toDbPurchaseRow(purchaseRecord)]);

      if (purError) {
        console.warn('Notice: purchases sync secondary table:', purError.message);
      }

      const localPurchases = this.getLocalPurchases();
      this.savePurchasesLocally([
        purchaseRecord,
        ...localPurchases.filter((p) => p.id !== purchaseRecord.id),
      ]);

      return { success: true, data: matRecord };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to connect to Supabase.' };
    }
  }

  /**
   * Fetches materials from the Supabase 'materials' table
   */
  public async getMaterials(): Promise<any[]> {
    if (this.client) {
      try {
        const { data, error } = await this.client
          .from('materials')
          .select('*')
          .order('created_at', { ascending: false });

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
   * Adds a purchase record to Supabase (purchases, materials, invoices, invoice_items) and local storage
   */
  public async addPurchase(
    record: PurchaseRecord,
    materialSource?: Material
  ): Promise<{ success: boolean; error?: string; storagePath?: string | null }> {
    // 1. Save to local storage cache first for offline resilience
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

      let ownerId: string | null = null;
      try {
        const { data: { user } } = await this.client.auth.getUser();
        ownerId = user?.id || null;
      } catch {
        ownerId = null;
      }

      const photoToPersist = storagePath || record.photoUrl;
      const dbRow = this.toDbPurchaseRow({
        ...record,
        photoUrl: photoToPersist,
      });

      const syncErrors: string[] = [];

      // A. Persist to public.purchases (snake_case columns)
      const { data: existingPur } = await this.client
        .from('purchases')
        .select('id')
        .eq('id', record.id)
        .maybeSingle();

      if (!existingPur) {
        let { error: purInsertErr } = await this.client.from('purchases').insert([dbRow]);
        if (purInsertErr && /project/i.test(purInsertErr.message || '')) {
          // Graceful fallback when project migration has not been applied yet on remote DB
          const fallbackRow = this.toDbPurchaseRow({ ...record, photoUrl: photoToPersist }, false);
          const retry = await this.client.from('purchases').insert([fallbackRow]);
          purInsertErr = retry.error;
        }
        if (purInsertErr && purInsertErr.code !== '23505') {
          syncErrors.push(`purchases: ${purInsertErr.message}`);
        }
      } else {
        let { error: purUpdateErr } = await this.client
          .from('purchases')
          .update(dbRow)
          .eq('id', record.id);
        if (purUpdateErr && /project/i.test(purUpdateErr.message || '')) {
          const fallbackRow = this.toDbPurchaseRow({ ...record, photoUrl: photoToPersist }, false);
          const retry = await this.client.from('purchases').update(fallbackRow).eq('id', record.id);
          purUpdateErr = retry.error;
        }
        if (purUpdateErr) {
          console.warn('[Supabase Purchases Update Notice]:', purUpdateErr.message);
        }
      }

      // B. Persist to public.materials catalog (deduplicated by sku)
      let materialId: string | null = null;
      const matPayload = {
        owner_id: ownerId,
        sku: record.sku || `MAT-${record.id.slice(-6)}`,
        name: (record.item || 'Material').trim(),
        normalized_name: (record.item || 'Material').toLowerCase().trim(),
        default_unit: record.unit || "no's",
        standard_price: Number(record.unitPrice) || 0,
      };

      const { data: existingMat } = await this.client
        .from('materials')
        .select('id')
        .eq('sku', matPayload.sku)
        .maybeSingle();

      if (!existingMat) {
        const { data: insertedMat, error: matInsertErr } = await this.client
          .from('materials')
          .insert([matPayload])
          .select('id')
          .single();
        if (matInsertErr) {
          syncErrors.push(`materials: ${matInsertErr.message}`);
        } else {
          materialId = insertedMat?.id || null;
        }
      } else {
        materialId = existingMat.id;
        await this.client.from('materials').update(matPayload).eq('id', existingMat.id);
      }

      // C. Persist normalized invoice + invoice_items
      const invoiceUUID = crypto.randomUUID();
      const { error: invError } = await this.client.from('invoices').insert([
        {
          id: invoiceUUID,
          owner_id: ownerId,
          supplier_name: (record.vendor || 'Unknown Vendor').trim(),
          invoice_number: record.invoiceNumber || materialSource?.invoiceNumber || `INV-${record.id.slice(-6)}`,
          invoice_date: record.date || new Date().toISOString().split('T')[0],
          currency: 'INR',
          subtotal: Number(record.totalPrice) || 0,
          tax_amount: Number(record.gstAmount) || 0,
          total_amount: Number(record.netAmount) || 0,
          storage_path: storagePath || record.photoUrl || null,
          notes: materialSource?.notes || null,
          extraction_status: 'confirmed',
        },
      ]);

      if (invError) {
        console.warn('[Supabase Invoices Notice]:', invError.message);
      } else {
        const { error: itemError } = await this.client.from('invoice_items').insert([
          {
            invoice_id: invoiceUUID,
            material_id: materialId,
            item_name: (record.item || 'Material').trim(),
            description: materialSource?.notes || null,
            quantity: Number(record.quantity) || 0,
            unit: record.unit || "no's",
            unit_price: Number(record.unitPrice) || 0,
            tax_amount: Number(record.gstAmount) || 0,
            line_total: Number(record.netAmount) || 0,
            confidence_score: Number(record.confidenceAverage ?? 1.0),
            review_status: 'confirmed',
          },
        ]);
        if (itemError) {
          console.warn('[Supabase Invoice Items Notice]:', itemError.message);
        }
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
   * Updates an existing purchase & material record in Supabase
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
      const dbRow = this.toDbPurchaseRow(record);
      let { error: purErr } = await this.client
        .from('purchases')
        .update(dbRow)
        .eq('id', id);

      if (purErr && /project/i.test(purErr.message || '')) {
        const fallbackRow = this.toDbPurchaseRow(record, false);
        const retry = await this.client.from('purchases').update(fallbackRow).eq('id', id);
        purErr = retry.error;
      }

      if (record.sku) {
        await this.client
          .from('materials')
          .update({
            name: (record.item || 'Material').trim(),
            normalized_name: (record.item || 'Material').toLowerCase().trim(),
            default_unit: record.unit || "no's",
            standard_price: Number(record.unitPrice) || 0,
          })
          .eq('sku', record.sku);
      }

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

      return { syncedCount, error: lastError };
    } catch (err: any) {
      return { syncedCount: 0, error: err?.message || 'Sync to Supabase failed.' };
    }
  }

  public async deletePurchase(id: string, sku?: string): Promise<{ success: boolean; error?: string }> {
    const current = this.getLocalPurchases();
    const filtered = current.filter((r) => r.id !== id);
    this.savePurchasesLocally(filtered);

    if (this.client) {
      try {
        await this.client.from('invoice_items').delete().eq('id', id);
        const { error: purErr } = await this.client.from('purchases').delete().eq('id', id);
        if (sku) {
          await this.client.from('materials').delete().eq('sku', sku);
        }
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
-- PW Materials: Complete Supabase PostgreSQL Schema & Security Migration
-- Version: 20261021_init_materials_schema.sql
-- Description: Normalized schema for invoices, materials catalog, invoice items,
--              Row-Level Security (RLS) policies, indexes, and Storage bucket.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Invoices Table: Stores invoice-level metadata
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

-- 2. Materials Table: Normalized Catalog of Materials/Items
CREATE TABLE IF NOT EXISTS public.materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sku TEXT,
  name TEXT NOT NULL,
  normalized_name TEXT,
  description TEXT,
  default_unit TEXT DEFAULT 'Nos',
  standard_price NUMERIC(12, 2) DEFAULT 0 CHECK (standard_price >= 0),
  category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 3. Invoice Items Table: Individual material line items
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  material_id UUID REFERENCES public.materials(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  description TEXT,
  quantity NUMERIC(12, 3) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT DEFAULT 'Nos',
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  tax_amount NUMERIC(12, 2) DEFAULT 0 CHECK (tax_amount >= 0),
  line_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  confidence_score NUMERIC(4, 3) CHECK (confidence_score >= 0 AND confidence_score <= 1.0),
  review_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (review_status IN ('draft', 'confirmed', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- 4. Purchases Table (Backward Compatibility)
CREATE TABLE IF NOT EXISTS public.purchases (
  id TEXT PRIMARY KEY,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  item TEXT NOT NULL,
  sku TEXT,
  vendor TEXT NOT NULL,
  company TEXT,
  quantity NUMERIC NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT DEFAULT 'Nos',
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
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.invoice_items(invoice_id);

-- Row Level Security
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow select invoices" ON public.invoices FOR SELECT USING (true);
CREATE POLICY "Allow insert invoices" ON public.invoices FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow select items" ON public.invoice_items FOR SELECT USING (true);
CREATE POLICY "Allow insert items" ON public.invoice_items FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow select materials" ON public.materials FOR SELECT USING (true);
CREATE POLICY "Allow insert materials" ON public.materials FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow select purchases" ON public.purchases FOR SELECT USING (true);
CREATE POLICY "Allow insert purchases" ON public.purchases FOR INSERT WITH CHECK (true);
`;
  }
}

export const supabaseService = new SupabaseService();
