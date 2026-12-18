// src/components/DownloadSection/DownloadSection.tsx
import React from 'react';
import {
  DownloadCloud,
  FileSpreadsheet,
  FileText,
  FileCode,
  Calendar,
  AlertCircle,
  ArrowRight,
  Filter,
  RotateCcw,
} from 'lucide-react';
import { useDownload, PresetRange, ExportFormat, GSTFilterType } from '@/hooks/useDownload';
import { PurchaseRecord } from '@/types';
import { useToast } from '@/components/Toast/ToastContext';

interface DownloadSectionProps {
  purchases: PurchaseRecord[];
}

export const DownloadSection: React.FC<DownloadSectionProps> = ({ purchases }) => {
  const { showToast } = useToast();
  const {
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
    filteredCount,
    filteredTotals,
    isDateRangeInvalid,
  } = useDownload(purchases);

  const handleExport = async () => {
    const res = await exportData();
    if (res.success) {
      showToast(
        `Exported ${res.count ?? filteredCount} ${res.count === 1 ? 'record' : 'records'} as ${(res.format || format).toUpperCase()}.`,
        'success'
      );
    } else if (res.error) {
      showToast(res.error, 'error');
    }
  };

  const presets: { id: PresetRange; label: string }[] = [
    { id: 'today', label: 'TODAY' },
    { id: '7days', label: 'LAST 7 DAYS' },
    { id: '30days', label: 'LAST 30 DAYS' },
  ];

  const formats: { id: ExportFormat; label: string; icon: React.ReactNode }[] = [
    { id: 'xlsx', label: 'XLSX', icon: <FileSpreadsheet size={15} /> },
    { id: 'pdf', label: 'PDF', icon: <FileText size={15} /> },
    { id: 'csv', label: 'CSV', icon: <FileCode size={15} /> },
  ];

  const gstModes: { id: GSTFilterType; label: string }[] = [
    { id: 'all', label: 'ALL BILLS' },
    { id: 'gst', label: 'GST ONLY' },
    { id: 'non-gst', label: 'NON-GST' },
  ];

  const hasActiveFilters = vendorFilter !== 'all' || projectFilter !== 'all' || gstFilter !== 'all';

  return (
    <div style={{ paddingBottom: '24px', width: '100%' }}>
      <section className="bento-export-grid">
        {/* Left Cell: Date Range, Vendor/Project/GST Filters & Format Toggles */}
        <div className="bento-export-left">
          <div
            style={{
              borderBottom: '2px solid var(--color-border)',
              paddingBottom: '12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <h2 style={{ fontSize: '22px', margin: 0 }}>EXPORT STATEMENT</h2>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="btn btn-secondary btn-sm"
                style={{ height: '30px', fontSize: '11px', padding: '0 10px' }}
              >
                <RotateCcw size={12} />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          {/* Date Range Presets */}
          <div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--text-primary)',
                marginBottom: '10px',
              }}
            >
              <Calendar size={14} strokeWidth={2.3} color="#1E293B" />
              <span>Date Range</span>
            </label>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '8px',
                marginBottom: '12px',
                width: '100%',
              }}
            >
              {presets.map((preset) => {
                const isActive = datePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    style={{
                      minHeight: '40px',
                      padding: '8px 6px',
                      borderRadius: '2px',
                      border: '2px solid var(--color-border)',
                      background: isActive ? 'var(--accent-lime)' : '#FFFFFF',
                      color: '#1E293B',
                      boxShadow: isActive ? 'var(--shadow-hard-xs)' : 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                      transition: 'all 0.12s ease',
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {/* From / To Date Inputs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
              <div>
                <label
                  style={{
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    display: 'block',
                    marginBottom: '4px',
                  }}
                >
                  From Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    applyPreset('custom');
                  }}
                  className="input-base"
                  style={{
                    height: '40px',
                    fontSize: '12px',
                    padding: '0 10px',
                    borderColor: isDateRangeInvalid ? '#991B1B' : 'var(--color-border)',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    display: 'block',
                    marginBottom: '4px',
                  }}
                >
                  To Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    applyPreset('custom');
                  }}
                  className="input-base"
                  style={{
                    height: '40px',
                    fontSize: '12px',
                    padding: '0 10px',
                    borderColor: isDateRangeInvalid ? '#991B1B' : 'var(--color-border)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Vendor, Project & GST Filters */}
          <div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--text-primary)',
                marginBottom: '10px',
              }}
            >
              <Filter size={14} strokeWidth={2.3} color="#1E293B" />
              <span>Filter Ledger</span>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', marginBottom: '10px' }}>
              <div>
                <label
                  htmlFor="export-vendor-filter"
                  style={{
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    display: 'block',
                    marginBottom: '4px',
                  }}
                >
                  Vendor
                </label>
                <select
                  id="export-vendor-filter"
                  value={vendorFilter}
                  onChange={(e) => setVendorFilter(e.target.value)}
                  className="input-base"
                  style={{ height: '40px', fontSize: '12px', padding: '0 8px' }}
                >
                  <option value="all">All Vendors</option>
                  {availableVendors.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="export-project-filter"
                  style={{
                    fontSize: '11px',
                    color: 'var(--text-secondary)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    display: 'block',
                    marginBottom: '4px',
                  }}
                >
                  Project / Site
                </label>
                <select
                  id="export-project-filter"
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  className="input-base"
                  style={{ height: '40px', fontSize: '12px', padding: '0 8px' }}
                >
                  <option value="all">All Projects</option>
                  <option value="__unassigned__">Unassigned Only</option>
                  {availableProjects.map((proj) => (
                    <option key={proj} value={proj}>
                      {proj}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '8px',
                width: '100%',
              }}
            >
              {gstModes.map((mode) => {
                const isSelected = gstFilter === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setGstFilter(mode.id)}
                    style={{
                      height: '36px',
                      borderRadius: '2px',
                      border: '2px solid var(--color-border)',
                      background: isSelected ? 'var(--accent-lavender)' : '#FFFFFF',
                      color: '#1E293B',
                      boxShadow: isSelected ? 'var(--shadow-hard-xs)' : 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      transition: 'all 0.12s ease',
                    }}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Export Format Toggles */}
          <div>
            <label
              style={{
                fontSize: '12px',
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--text-primary)',
                display: 'block',
                marginBottom: '8px',
              }}
            >
              Export Format
            </label>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '8px',
                width: '100%',
              }}
            >
              {formats.map((fmt) => {
                const isSelected = format === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setFormat(fmt.id)}
                    style={{
                      height: '42px',
                      borderRadius: '2px',
                      border: '2px solid var(--color-border)',
                      background: isSelected ? 'var(--accent-lime)' : '#FFFFFF',
                      color: '#1E293B',
                      boxShadow: isSelected ? 'var(--shadow-hard-xs)' : 'none',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '0 6px',
                      minWidth: 0,
                      transition: 'all 0.12s ease',
                    }}
                  >
                    {fmt.icon}
                    <span>{fmt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Cell: Streamlined Export Summary + Download Action */}
        <div className="bento-export-right">
          <div
            className="bento-featured-shadow"
            style={{
              background: '#FFFFFF',
              border: '2px solid var(--color-border)',
              borderRadius: '2px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                borderBottom: '2px solid var(--color-border)',
                paddingBottom: '10px',
              }}
            >
              <h3 style={{ fontSize: '15px', margin: 0 }}>EXPORT SUMMARY</h3>
              <span className="badge badge-pink">{format.toUpperCase()}</span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '12px',
                  borderRight: '2px solid var(--color-border)',
                  borderBottom: '2px solid var(--color-border)',
                  background: '#FFFFFF',
                }}
              >
                <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'block' }}>
                  Records Selected
                </span>
                <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700 }}>
                  {filteredCount}
                </span>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>
                  of {purchases.length} total
                </span>
              </div>

              <div
                style={{
                  padding: '12px',
                  borderBottom: '2px solid var(--color-border)',
                  background: 'var(--bg-surface-subtle)',
                }}
              >
                <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'block' }}>
                  Date Window
                </span>
                <div className="tabular-nums" style={{ fontSize: '12px', fontWeight: 700, marginTop: '4px' }}>
                  <div>{startDate}</div>
                  <div style={{ color: 'var(--text-muted)' }}>→ {endDate}</div>
                </div>
              </div>

              <div
                style={{
                  padding: '12px',
                  borderRight: '2px solid var(--color-border)',
                  background: '#FFFFFF',
                }}
              >
                <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'block' }}>
                  Filtered Net Spend
                </span>
                <span className="font-display tabular-nums" style={{ fontSize: '18px', fontWeight: 700 }}>
                  ₹{Math.round(filteredTotals.netAmount).toLocaleString('en-IN')}
                </span>
              </div>

              <div style={{ padding: '12px', background: 'var(--bg-surface-subtle)' }}>
                <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', display: 'block' }}>
                  Input GST Credit
                </span>
                <span className="font-display tabular-nums" style={{ fontSize: '18px', fontWeight: 700 }}>
                  ₹{Math.round(filteredTotals.gstAmount).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {hasActiveFilters && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {vendorFilter !== 'all' && <span className="badge badge-lavender">Vendor: {vendorFilter}</span>}
                {projectFilter !== 'all' && (
                  <span className="badge badge-lime">
                    Project: {projectFilter === '__unassigned__' ? 'Unassigned' : projectFilter}
                  </span>
                )}
                {gstFilter !== 'all' && (
                  <span className="badge badge-pink">{gstFilter === 'gst' ? 'GST Only' : 'Non-GST Only'}</span>
                )}
              </div>
            )}

            {isDateRangeInvalid && (
              <div
                style={{
                  background: 'var(--accent-danger)',
                  border: '2px solid var(--color-border)',
                  borderRadius: '2px',
                  padding: '10px 12px',
                  fontSize: '12px',
                  color: 'var(--accent-danger-text)',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <AlertCircle size={15} />
                <span>Start date cannot be after end date.</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || filteredCount === 0 || isDateRangeInvalid}
            className="btn btn-primary"
            style={{
              height: '48px',
              width: '100%',
              fontSize: '13px',
              fontWeight: 700,
            }}
          >
            {isExporting ? (
              <>
                <span className="animate-spin">⟳</span>
                <span>GENERATING {format.toUpperCase()}...</span>
              </>
            ) : isDateRangeInvalid ? (
              <span>INVALID DATE RANGE</span>
            ) : filteredCount === 0 ? (
              <span>NO RECORDS TO EXPORT</span>
            ) : (
              <>
                <DownloadCloud size={17} strokeWidth={2.3} />
                <span>DOWNLOAD EXPORT</span>
                <ArrowRight size={15} strokeWidth={2.5} />
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
};
