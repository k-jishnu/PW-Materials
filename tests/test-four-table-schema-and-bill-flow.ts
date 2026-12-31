// tests/test-four-table-schema-and-bill-flow.ts
//
// Verifies strict alignment with the 4-table Supabase schema:
//   profiles, invoices, purchases, materials
// 1. Zero references to audit_logs or invoice_items in src/ and api/
// 2. Handwritten Indian electrical bill AI extraction normalization & grand total cross-check
// 3. Unique, trimmed material name deduplication (no prices/invoice rows in materials)
// 4. saveVerifiedBill writes 1 invoice row, N purchase rows, and unique names only to materials
// 5. Data & Storage Status UI tracks invoices, purchases, and materials only
//

import fs from 'node:fs';
import path from 'node:path';
import { validateAndNormalizeRecognition, normalizeUnit } from '../src/services/aiRecognitionEngine';
import { extractUniqueMaterialNames, supabaseService } from '../src/services/supabaseClient';
import type { PurchaseRecord } from '../src/types';

let passCount = 0;
let failCount = 0;

function assert(condition: boolean, name: string) {
  if (condition) {
    console.log(`✅ [PASS] ${name}`);
    passCount++;
  } else {
    console.error(`❌ [FAIL] ${name}`);
    failCount++;
  }
}

function collectFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, acc);
    } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

async function run() {
  console.log('================================================================');
  console.log('TEST SUITE: 4-TABLE SCHEMA & HANDWRITTEN BILL FLOW');
  console.log('================================================================\n');

  // 1. Zero references to deleted tables in src/ and api/
  console.log('--- 1. REMOVED TABLES CODE AUDIT ---');
  const codeFiles = [...collectFiles('src'), ...collectFiles('api')];
  const forbidden = /\b(audit_logs|invoice_items|AuditLogEntry|InvoiceItemEntity|requestAccountDeletion|getAuditLogs)\b/;
  const offenders: string[] = [];
  for (const f of codeFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    if (forbidden.test(txt)) offenders.push(f);
  }
  assert(offenders.length === 0, `Zero deleted-table references in src/ & api/ (found: ${offenders.join(', ') || 'none'})`);

  // 2. Unit normalization & handwritten Indian electrical bill cross-check
  console.log('\n--- 2. HANDWRITTEN BILL NORMALIZATION & TOTAL CROSS-CHECK ---');
  assert(normalizeUnit('roll') === 'rolls', 'roll -> rolls');
  assert(normalizeUnit('coil') === 'rolls', 'coil -> rolls');
  assert(normalizeUnit('nos.') === "no's", "nos. -> no's");
  assert(normalizeUnit('SET') === 'sets', 'SET -> sets');
  assert(normalizeUnit('mtrs') === 'meters', 'mtrs -> meters');

  const matchingBill = validateAndNormalizeRecognition({
    document_type: 'invoice',
    supplier_name: 'Sri Balaji Electricals',
    invoice_number: 'MEMO-42',
    invoice_date: '31/12/2026',
    total_amount: '4,850',
    line_items: [
      { item_name: '32A DP MCB', quantity: 4, unit: 'nos', unit_price: 450, line_total: 1800, confidence_score: 0.92 },
      { item_name: '1.5 sq.mm RYB Wire', quantity: 2, unit: 'roll', unit_price: 1125, line_total: 2250, confidence_score: 0.86 },
      { item_name: '4-Way SPN DB', quantity: 1, unit: 'set', unit_price: null, line_total: 800, confidence_score: 0.8 },
    ],
  });

  assert(matchingBill.invoice_date === '2026-12-31', 'Parses Indian DD/MM/YYYY date accurately');
  assert(matchingBill.line_items[0].unit === "no's", 'Normalizes line unit nos -> no\'s');
  assert(matchingBill.line_items[1].unit === 'rolls', 'Normalizes line unit roll -> rolls');
  assert(matchingBill.line_items[2].unit === 'sets', 'Normalizes line unit set -> sets');
  assert(matchingBill.line_items[2].unit_price === 800, 'Computes unit_price from line_total / qty when rate missing');
  assert(matchingBill.computed_line_sum === 4850, 'Computes exact line sum 4850');
  assert(matchingBill.total_mismatch === false, 'Flags matching grand total as verified');
  assert(matchingBill.total_difference === 0, 'Total difference is 0 when matching');

  const mismatchBill = validateAndNormalizeRecognition({
    document_type: 'receipt',
    supplier_name: 'Lakshmi Hardware',
    total_amount: 5000,
    line_items: [
      { item_name: '63A TPN MCCB', quantity: 2, unit: 'nos', unit_price: 2100, line_total: 4200, confidence_score: 0.72 },
      { item_name: '2.5 sq.mm RYB Wire', quantity: 1, unit: 'roll', unit_price: 500, line_total: 500, confidence_score: 0.65 },
    ],
  });
  assert(mismatchBill.computed_line_sum === 4700, 'Computes line sum 4700 for mismatched bill');
  assert(mismatchBill.total_mismatch === true, 'Flags mismatched handwritten grand total');
  assert(mismatchBill.total_difference === -300, 'Computes exact total_difference (-300)');

  // 3. Unique material names deduplication
  console.log('\n--- 3. UNIQUE MATERIAL NAME DEDUPLICATION ---');
  const deduped = extractUniqueMaterialNames([
    '  32A DP MCB ',
    '32a dp   mcb',
    '',
    null,
    '1.5 sq.mm RYB Wire',
    '  1.5 sq.mm ryb wire',
    '63A TPN MCCB',
  ]);
  assert(deduped.length === 3, 'Deduplicates case-insensitively and ignores blanks/nulls');
  assert(deduped[0] === '32A DP MCB', 'Trims and preserves original display casing');
  assert(deduped[1] === '1.5 sq.mm RYB Wire', 'Collapses whitespace cleanly');
  assert(deduped[2] === '63A TPN MCCB', 'Keeps distinct materials');

  // 4. saveVerifiedBill exact table mapping (1 invoice, N purchases, unique names only in materials)
  console.log('\n--- 4. EXACT SAVE MAPPING (MOCK SUPABASE CLIENT) ---');
  const insertedByTable: Record<string, any[]> = {
    invoices: [],
    purchases: [],
    materials: [{ name: 'Existing Wire' }],
  };
  const deletedFromTables: string[] = [];

  const mockClient = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-123' } } }) },
    from: (table: string) => ({
      select: () => ({
        then: undefined,
        eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        order: async () => ({ data: insertedByTable[table] || [], error: null }),
        // Direct await on .from('materials').select('name')
      }),
      insert: async (rows: any[]) => {
        if (!insertedByTable[table]) insertedByTable[table] = [];
        insertedByTable[table].push(...rows);
        return { data: rows, error: null };
      },
      update: (payload: any) => ({
        eq: async () => ({ data: payload, error: null }),
      }),
      delete: () => ({
        eq: async () => {
          deletedFromTables.push(table);
          return { data: null, error: null };
        },
      }),
    }),
  };

  // Override select for direct await on .from('materials').select('name')
  const origFrom = mockClient.from;
  mockClient.from = (table: string) => {
    const api = origFrom(table);
    return {
      ...api,
      select: () => {
        const promise = Promise.resolve({ data: insertedByTable[table] || [], error: null }) as any;
        promise.eq = () => ({ maybeSingle: async () => ({ data: null, error: null }) });
        promise.order = async () => ({ data: insertedByTable[table] || [], error: null });
        return promise;
      },
    };
  };

  const origClient = (supabaseService as any).client;
  (supabaseService as any).client = mockClient;
  // Stub localStorage for Node environment
  const origLS = (globalThis as any).localStorage;
  const mem = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };

  try {
    const sampleRecords: PurchaseRecord[] = [
      {
        id: 'pur-1',
        date: '2026-12-31',
        item: '  32A DP MCB  ',
        sku: 'SWC-1',
        vendor: 'Sri Balaji Electricals',
        company: 'Havells',
        quantity: 4,
        unit: "no's",
        unitPrice: 450,
        totalPrice: 1800,
        gstRate: 0,
        gstAmount: 0,
        netAmount: 1800,
        isGSTInvoice: false,
        aiRecognized: true,
        confidenceAverage: 0.92,
        createdAt: '2026-12-31T10:00:00Z',
        invoiceNumber: 'MEMO-42',
      },
      {
        id: 'pur-2',
        date: '2026-12-31',
        item: '32a dp mcb',
        sku: 'SWC-2',
        vendor: 'Sri Balaji Electricals',
        company: 'Havells',
        quantity: 2,
        unit: "no's",
        unitPrice: 450,
        totalPrice: 900,
        gstRate: 0,
        gstAmount: 0,
        netAmount: 900,
        isGSTInvoice: false,
        aiRecognized: true,
        confidenceAverage: 0.9,
        createdAt: '2026-12-31T10:00:01Z',
        invoiceNumber: 'MEMO-42',
      },
      {
        id: 'pur-3',
        date: '2026-12-31',
        item: 'Existing Wire',
        sku: 'SWC-3',
        vendor: 'Sri Balaji Electricals',
        company: 'Polycab',
        quantity: 1,
        unit: 'rolls',
        unitPrice: 1125,
        totalPrice: 1125,
        gstRate: 0,
        gstAmount: 0,
        netAmount: 1125,
        isGSTInvoice: false,
        aiRecognized: true,
        confidenceAverage: 0.88,
        createdAt: '2026-12-31T10:00:02Z',
        invoiceNumber: 'MEMO-42',
      },
    ];

    const saveRes = await supabaseService.saveVerifiedBill(sampleRecords, null, {
      extractedGrandTotal: 3825,
      documentType: 'invoice',
    });

    assert(saveRes.success === true, 'saveVerifiedBill succeeds');
    assert(insertedByTable.invoices.length === 1, 'Writes exactly 1 row to invoices per bill submission');
    assert(insertedByTable.invoices[0].total_amount === 3825, 'Invoice row stores verified bill total 3825');
    assert(insertedByTable.purchases.length === 3, 'Writes all 3 verified line items to purchases');
    assert(insertedByTable.purchases.every((r) => r.invoice_number === 'MEMO-42'), 'Purchase rows carry invoice_number reference');
    // Existing Wire was already in materials; 32A DP MCB & 32a dp mcb deduped to 1 row
    assert(insertedByTable.materials.length === 2, 'Materials receives only 1 new unique name (total 2)');
    const insertedMat = insertedByTable.materials[1];
    assert(
      Object.keys(insertedMat).length === 1 && insertedMat.name === '32A DP MCB',
      'Materials row contains ONLY { name } (no prices, no invoice fields)'
    );

    await supabaseService.deletePurchase('pur-1');
    assert(
      deletedFromTables.length === 1 && deletedFromTables[0] === 'purchases',
      'deletePurchase deletes only from purchases (never invoice_items or shared materials)'
    );
  } finally {
    (supabaseService as any).client = origClient;
    (globalThis as any).localStorage = origLS;
  }

  // 5. UI checks (Data & Storage Status + Submit button + no auto-submit)
  console.log('\n--- 5. UI VERIFICATION ---');
  const settingsContent = fs.readFileSync(path.resolve('src/pages/SettingsPage.tsx'), 'utf8');
  assert(
    settingsContent.includes('dbInvoicesCount') &&
      settingsContent.includes('dbPurchasesCount') &&
      settingsContent.includes('dbMaterialsCount'),
    'Settings Data & Storage Status tracks invoices, purchases, and materials'
  );
  assert(
    !settingsContent.includes('invoice_items') && !settingsContent.includes('audit_logs'),
    'SettingsPage has zero references to deleted tables'
  );

  const modalContent = fs.readFileSync(path.resolve('src/components/MaterialsList/AddMaterialModal.tsx'), 'utf8');
  assert(modalContent.includes("Submit (${items.length} items)") && modalContent.includes("'Submit'"), 'Verification modal button reads Submit');
  assert(modalContent.includes('Total Mismatch'), 'Verification modal flags handwritten total mismatch');
  assert(modalContent.includes('Bill Total Verified'), 'Verification modal shows verified bill total state');

  console.log('\n================================================================');
  console.log(`TOTAL CHECKS: ${passCount} passed, ${failCount} failed.`);
  console.log('================================================================');
  if (failCount > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
