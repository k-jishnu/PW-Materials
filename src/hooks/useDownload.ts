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
        const [jspdfMod, autotableMod] = (await Promise.all([
          import('jspdf'),
          import('jspdf-autotable'),
        ])) as any[];
        const JsPDFClass = jspdfMod.default?.jsPDF || jspdfMod.jsPDF || jspdfMod.default;
        const autoTable = autotableMod.default?.default || autotableMod.default || autotableMod;
        const doc = new JsPDFClass({ orientation: 'landscape', unit: 'mm', format: 'a4' });

        // Load logo
        let logoDataUrl: string | null = null;
        try {
          const res = await fetch('/assets/aistudio/pwelc_logo_d0991148.png');
          if (res.ok) {
            const blob = await res.blob();
            logoDataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.onerror = () => resolve('');
              reader.readAsDataURL(blob);
            });
          }
        } catch {
          // Graceful fallback if image unavailable
        }

        // 1. Top Logo Box (Crisp dark slate border & background)
        if (logoDataUrl) {
          doc.setFillColor(15, 23, 42); // #0F172A
          doc.setDrawColor(30, 41, 59); // #1E293B
          doc.setLineWidth(0.4);
          doc.roundedRect(14, 9, 16, 16, 1, 1, 'FD');
          try {
            doc.addImage(logoDataUrl, 'PNG', 14.5, 9.5, 15, 15);
          } catch {
            // Ignore image rendering error
          }
        }

        const textStartX = logoDataUrl ? 34 : 14;

        // 2. Soft Lime PW MATERIALS Badge
        doc.setFillColor(217, 249, 157); // #D9F99D
        doc.setDrawColor(30, 41, 59);
        doc.setLineWidth(0.3);
        doc.rect(textStartX, 9, 28, 5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(30, 41, 59);
        doc.text('PW MATERIALS', textStartX + 2.5, 12.8);

        // 3. Main Title
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(30, 41, 59);
        doc.text('MATERIAL PURCHASE STATEMENT', textStartX, 19.5);

        // 4. Subtitle (Period, Filters, Generated Date)
        const activeFilterParts: string[] = [];
        if (vendorFilter !== 'all') activeFilterParts.push(`Vendor: ${vendorFilter}`);
        if (projectFilter !== 'all') {
          activeFilterParts.push(`Project: ${projectFilter === '__unassigned__' ? 'Unassigned' : projectFilter}`);
        }
        if (gstFilter !== 'all') {
          activeFilterParts.push(`Tax: ${gstFilter === 'gst' ? 'GST Only' : 'Non-GST Only'}`);
        }
        const filterSuffix = activeFilterParts.length > 0 ? `  •  ${activeFilterParts.join('  •  ')}` : '';

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Period: ${startDate} to ${endDate}${filterSuffix}  |  Generated: ${new Date().toLocaleDateString('en-IN')}`,
          textStartX,
          24.5
        );

        // 5. Right-Hand Bento Summary Strip (3 boxes matching Neo-Brutalism)
        // Box 1: Records
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(30, 41, 59);
        doc.setLineWidth(0.35);
        doc.rect(184, 9, 26, 16, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text('RECORDS', 186.5, 13.5);
        doc.setFont('courier', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(30, 41, 59);
        doc.text(String(records.length), 186.5, 21);

        // Box 2: Total Purchases
        doc.setFillColor(217, 249, 157); // Soft lime
        doc.setDrawColor(30, 41, 59);
        doc.rect(212, 9, 36, 16, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(30, 41, 59);
        doc.text('TOTAL PURCHASES', 214.5, 13.5);
        doc.setFont('courier', 'bold');
        doc.setFontSize(9.5);
        doc.text(`Rs. ${Math.round(filteredTotals.netAmount).toLocaleString('en-IN')}`, 214.5, 21);

        // Box 3: Total Input GST
        doc.setFillColor(196, 181, 253); // Soft lavender
        doc.setDrawColor(30, 41, 59);
        doc.rect(250, 9, 33, 16, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(30, 41, 59);
        doc.text('INPUT GST', 252.5, 13.5);
        doc.setFont('courier', 'bold');
        doc.setFontSize(9.5);
        doc.text(`Rs. ${Math.round(filteredTotals.gstAmount).toLocaleString('en-IN')}`, 252.5, 21);

        // Horizontal divider line
        doc.setDrawColor(30, 41, 59);
        doc.setLineWidth(0.4);
        doc.line(14, 28, 283, 28);

        // 6. Table Formatting (Using Rs. instead of broken glyphs)
        const safeCurrencyPDF = (v: any) =>
          typeof v === 'number' && !isNaN(v) ? `Rs. ${Math.round(v).toLocaleString('en-IN')}` : '—';
        const safeQtyPDF = (q: any, u: any) =>
          typeof q === 'number' && !isNaN(q) ? `${q} ${u || ''}`.trim() : '—';
        const safeTaxRatePDF = (r: any) =>
          typeof r === 'number' && !isNaN(r) ? `${r}%` : '—';

        const tableColumn = [
          '#',
          'Date',
          'SKU',
          'Material Item',
          'Vendor',
          'Project',
          'Qty',
          'Rate (Rs.)',
          'SubTotal (Rs.)',
          'GST (%)',
          'Net Total (Rs.)',
        ];

        const tableRows = records.map((r, i) => [
          i + 1,
          r.date || '—',
          r.sku || '—',
          r.item || 'Unspecified Item',
          r.vendor || '—',
          resolveRecordProject(r) || '—',
          safeQtyPDF(r.quantity, r.unit),
          safeCurrencyPDF(r.unitPrice),
          safeCurrencyPDF(r.totalPrice),
          safeTaxRatePDF(r.gstRate),
          safeCurrencyPDF(r.netAmount),
        ]);

        autoTable(doc, {
          startY: 32,
          head: [tableColumn],
          body:
            tableRows.length > 0
              ? tableRows
              : [['—', '—', '—', 'No records match selected filters', '—', '—', '—', '—', '—', '—', '—']],
          theme: 'grid',
          headStyles: {
            fillColor: [30, 41, 59],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 8,
            lineWidth: 0.3,
            lineColor: [30, 41, 59],
          },
          bodyStyles: {
            textColor: [30, 41, 59],
            fontSize: 7.5,
            font: 'courier',
            cellPadding: 2.2,
            lineWidth: 0.15,
            lineColor: [203, 213, 225],
          },
          alternateRowStyles: {
            fillColor: [248, 250, 252],
          },
          columnStyles: {
            0: { halign: 'center', cellWidth: 8 },
            1: { halign: 'center', cellWidth: 22 },
            2: { halign: 'left', cellWidth: 24 },
            3: { halign: 'left' },
            4: { halign: 'left' },
            5: { halign: 'left', cellWidth: 24 },
            6: { halign: 'right', cellWidth: 16 },
            7: { halign: 'right', cellWidth: 22 },
            8: { halign: 'right', cellWidth: 24 },
            9: { halign: 'center', cellWidth: 16 },
            10: { halign: 'right', cellWidth: 24, fontStyle: 'bold' },
          },
          didDrawPage: (data: any) => {
            const pageHeight = doc.internal.pageSize.getHeight();
            const pageWidth = doc.internal.pageSize.getWidth();
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(148, 163, 184);
            doc.text('PW Materials Inventory Ledger • Confidential Report', 14, pageHeight - 6);
            doc.text(`Page ${data.pageNumber} of ${data.pageCount}`, pageWidth - 28, pageHeight - 6);
          },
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
