// src/hooks/useDownload.ts
import { useState, useCallback, useMemo } from 'react';
import { PurchaseRecord } from '@/types';
import { preferencesService } from '@/services/preferencesService';

export type PresetRange = 'today' | '7days' | '30days' | 'custom' | '1day' | '1week' | '1month';
export type ExportFormat = 'xlsx' | 'pdf' | 'csv';
export type GSTFilterType = 'all' | 'gst' | 'non-gst';

function resolveRecordProject(record: PurchaseRecord): string {
  return (record.project || preferencesService.getRecordProject(record.id) || '').trim();
}

export const useDownload = (purchases: PurchaseRecord[]) => {
  const [datePreset, setDatePreset] = useState<PresetRange>('30days');
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [vendorFilter, setVendorFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [gstFilter, setGstFilter] = useState<GSTFilterType>('all');
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [isExporting, setIsExporting] = useState(false);

  const applyPreset = useCallback((preset: PresetRange) => {
    setDatePreset(preset);
    if (preset === 'custom') return;

    const end = new Date();
    const start = new Date();

    if (preset === 'today' || preset === '1day') {
      // Today (start and end are same)
    } else if (preset === '7days' || preset === '1week') {
      start.setDate(end.getDate() - 7);
    } else if (preset === '30days' || preset === '1month') {
      start.setDate(end.getDate() - 30);
    }

    setStartDate(start.toISOString().split('T')[0]);
    setEndDate(end.toISOString().split('T')[0]);
  }, []);

  const resetFilters = useCallback(() => {
    setVendorFilter('all');
    setProjectFilter('all');
    setGstFilter('all');
    applyPreset('30days');
  }, [applyPreset]);

  const availableVendors = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      const v = (p.vendor || '').trim();
      if (v) set.add(v);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [purchases]);

  const availableProjects = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      const proj = resolveRecordProject(p);
      if (proj) set.add(proj);
    });
    preferencesService.getPreferences().projects.forEach((proj) => {
      if (proj.name.trim()) set.add(proj.name.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [purchases]);

  const isDateRangeInvalid = startDate > endDate;

  const getFilteredRecords = useCallback(() => {
    if (startDate > endDate) return [];
    return purchases.filter((p) => {
      if (p.date) {
        const recordDate = p.date.split('T')[0];
        if (recordDate < startDate || recordDate > endDate) {
          return false;
        }
      }

      if (vendorFilter !== 'all') {
        const v = (p.vendor || '').trim();
        if (v !== vendorFilter) return false;
      }

      if (projectFilter !== 'all') {
        const proj = resolveRecordProject(p);
        if (projectFilter === '__unassigned__') {
          if (proj !== '') return false;
        } else if (proj !== projectFilter) {
          return false;
        }
      }

      if (gstFilter === 'gst' && !p.isGSTInvoice) return false;
      if (gstFilter === 'non-gst' && p.isGSTInvoice) return false;

      return true;
    });
  }, [purchases, startDate, endDate, vendorFilter, projectFilter, gstFilter]);

  const filteredRecords = useMemo(() => getFilteredRecords(), [getFilteredRecords]);

  const filteredTotals = useMemo(() => {
    return filteredRecords.reduce(
      (acc, r) => {
        const net =
          typeof r.netAmount === 'number'
            ? r.netAmount
            : (r.totalPrice || 0) + (r.gstAmount || 0);
        const gst = typeof r.gstAmount === 'number' ? r.gstAmount : 0;
        return {
          netAmount: acc.netAmount + net,
          gstAmount: acc.gstAmount + gst,
        };
      },
      { netAmount: 0, gstAmount: 0 }
    );
  }, [filteredRecords]);

  const exportData = useCallback(async (): Promise<{
    success: boolean;
    count?: number;
    format?: ExportFormat;
    error?: string;
  }> => {
    setIsExporting(true);
    const records = filteredRecords;

    try {
      const fileName = `PW_Materials_Statement_${startDate}_to_${endDate}`;

      const safeCurrency = (v: any) =>
        typeof v === 'number' && !isNaN(v) ? `₹${v.toLocaleString('en-IN')}` : '—';
      const safeQty = (q: any, u: any) =>
        typeof q === 'number' && !isNaN(q) ? `${q} ${u || ''}`.trim() : '—';
      const safeTaxRate = (r: any) =>
        typeof r === 'number' && !isNaN(r) ? `${r}%` : '—';

      if (format === 'xlsx') {
        const XLSX = await import('xlsx');
        const worksheetData = records.map((r, idx) => ({
          'Sl No': idx + 1,
          Date: r.date || '—',
          'SKU / SWC': r.sku || '—',
          'Material Item': r.item || 'Unspecified Item',
          Vendor: r.vendor || '—',
          'Project / Site': resolveRecordProject(r) || '—',
          Company: r.company || 'PW',
          Quantity: r.quantity !== null && r.quantity !== undefined ? `${r.quantity} ${r.unit || ''}`.trim() : '—',
          'Unit Price (₹)': typeof r.unitPrice === 'number' ? r.unitPrice : '',
          'Sub Total (₹)': typeof r.totalPrice === 'number' ? r.totalPrice : '',
          'GST Rate (%)': typeof r.gstRate === 'number' ? `${r.gstRate}%` : '—',
          'GST Amount (₹)': typeof r.gstAmount === 'number' ? r.gstAmount : '',
          'Net Total (₹)': typeof r.netAmount === 'number' ? r.netAmount : '',
          'Invoice Type': r.isGSTInvoice ? 'GST Tax Invoice' : 'Cash / Non-GST Bill',
          'AI Recognized': r.aiRecognized ? 'Yes' : 'Manual',
        }));

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(
          worksheetData.length > 0 ? worksheetData : [{ Status: 'No records for selected filters' }]
        );
        XLSX.utils.book_append_sheet(wb, ws, 'Purchases Statement');
        XLSX.writeFile(wb, `${fileName}.xlsx`);
      } else if (format === 'csv') {
        const headers = [
          'Sl No',
          'Date',
          'SKU',
          'Item',
          'Vendor',
          'Project',
          'Company',
          'Quantity',
          'UnitPrice',
          'SubTotal',
          'GSTRate',
          'GSTAmount',
          'NetTotal',
          'InvoiceType',
        ];
        const rows = records.map((r, idx) => [
          idx + 1,
          r.date || '',
          r.sku || '',
          `"${String(r.item || '').replace(/"/g, '""')}"`,
          `"${String(r.vendor || '').replace(/"/g, '""')}"`,
          `"${String(resolveRecordProject(r)).replace(/"/g, '""')}"`,
          `"${String(r.company || 'PW').replace(/"/g, '""')}"`,
          r.quantity !== null && r.quantity !== undefined ? `"${r.quantity} ${r.unit || ''}"` : '""',
          typeof r.unitPrice === 'number' ? r.unitPrice : '',
          typeof r.totalPrice === 'number' ? r.totalPrice : '',
          typeof r.gstRate === 'number' ? `"${r.gstRate}%"` : '""',
          typeof r.gstAmount === 'number' ? r.gstAmount : '',
          typeof r.netAmount === 'number' ? r.netAmount : '',
          r.isGSTInvoice ? '"GST Tax Invoice"' : '"Non-GST Bill"',
        ]);

        const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `${fileName}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } else if (format === 'pdf') {
        const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
          import('jspdf'),
          import('jspdf-autotable'),
        ]);
        const doc = new jsPDF({ orientation: 'landscape' });

        // Header
        doc.setFontSize(18);
        doc.setTextColor(30, 41, 59);
        doc.text('PW Materials - Material Purchase Statement', 14, 18);

        const activeFilterParts: string[] = [];
        if (vendorFilter !== 'all') activeFilterParts.push(`Vendor: ${vendorFilter}`);
        if (projectFilter !== 'all') {
          activeFilterParts.push(`Project: ${projectFilter === '__unassigned__' ? 'Unassigned' : projectFilter}`);
        }
        if (gstFilter !== 'all') {
          activeFilterParts.push(`Tax: ${gstFilter === 'gst' ? 'GST Only' : 'Non-GST Only'}`);
        }

        doc.setFontSize(10);
        doc.setTextColor(100, 116, 139);
        const filterSuffix = activeFilterParts.length > 0 ? ` | ${activeFilterParts.join(' • ')}` : '';
        doc.text(
          `Period: ${startDate} to ${endDate}${filterSuffix} | Generated: ${new Date().toLocaleDateString('en-IN')}`,
          14,
          26
        );

        doc.text(
          `Records: ${records.length} | Total Purchases: ₹${filteredTotals.netAmount.toLocaleString('en-IN')} | Total Input GST: ₹${filteredTotals.gstAmount.toLocaleString('en-IN')}`,
          14,
          32
        );

        const tableColumn = [
          '#',
          'Date',
          'SKU',
          'Material Item',
          'Vendor',
          'Project',
          'Qty',
          'Rate (₹)',
          'SubTotal (₹)',
          'GST (%)',
          'Net Total (₹)',
        ];

        const tableRows = records.map((r, i) => [
          i + 1,
          r.date || '—',
          r.sku || '—',
          r.item || 'Unspecified Item',
          r.vendor || '—',
          resolveRecordProject(r) || '—',
          safeQty(r.quantity, r.unit),
          safeCurrency(r.unitPrice),
          safeCurrency(r.totalPrice),
          safeTaxRate(r.gstRate),
          safeCurrency(r.netAmount),
        ]);

        autoTable(doc, {
          startY: 38,
          head: [tableColumn],
          body:
            tableRows.length > 0
              ? tableRows
              : [['—', '—', '—', 'No records match selected filters', '—', '—', '—', '—', '—', '—', '—']],
          theme: 'striped',
          headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
          styles: { fontSize: 8.5, cellPadding: 2.5 },
        });

        doc.save(`${fileName}.pdf`);
      }

      return { success: true, count: records.length, format };
    } catch (e: any) {
      console.error('Export error:', e);
      return {
        success: false,
        error: e?.message || 'Error generating export file. Please try again.',
      };
    } finally {
      setIsExporting(false);
    }
  }, [filteredRecords, filteredTotals, format, startDate, endDate, vendorFilter, projectFilter, gstFilter]);

  return {
    datePreset,
    applyPreset,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    vendorFilter,
    setVendorFilter,
    projectFilter,
    setProjectFilter,
    gstFilter,
    setGstFilter,
    availableVendors,
    availableProjects,
    resetFilters,
    format,
    setFormat,
    isExporting,
    exportData,
    filteredCount: filteredRecords.length,
    filteredTotals,
    isDateRangeInvalid,
  };
};
