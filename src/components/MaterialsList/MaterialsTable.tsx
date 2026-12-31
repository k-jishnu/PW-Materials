import React, { useState, useMemo, useEffect } from 'react';
import { Material, PurchaseRecord } from '@/types';
import { MaterialCard } from './MaterialCard';
import { ConfidenceBadge } from './ConfidenceBadge';
import {
  Plus,
  ArrowUpDown,
  LayoutGrid,
  Table as TableIcon,
  Trash2,
  Package,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  FileText,
} from 'lucide-react';
import { PhotoThumbnail } from './PhotoThumbnail';
import { PhotoPreviewModal } from './PhotoPreviewModal';
import { ActiveRoute } from '@/hooks/useAppRouter';

interface MaterialsTableProps {
  materials: Material[];
  purchases?: PurchaseRecord[];
  onCommit?: (id: string) => void;
  onCommitAll?: () => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onUpdateField: (id: string, field: any, value: any) => void;
  onOpenAdd: () => void;
  onNavigate?: (route: ActiveRoute) => void;
  isReadOnlyViewer?: boolean;
}

type QuickFilter = 'all' | 'gst' | 'non-gst' | 'this-month';
const PAGE_SIZE = 8;

export const MaterialsTable: React.FC<MaterialsTableProps> = ({
  materials,
  purchases = [],
  onCommit = () => {},
  onDelete,
  onDuplicate,
  onUpdateField,
  onOpenAdd,
  onNavigate,
  isReadOnlyViewer = false,
}) => {
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() => {
    try {
      const saved = localStorage.getItem('pw_materials_view_mode');
      if (saved === 'card' || saved === 'table') {
        return saved;
      }
    } catch {
      // Ignore
    }
    return 'table';
  });

  const handleSetViewMode = (mode: 'card' | 'table') => {
    setViewMode(mode);
    try {
      localStorage.setItem('pw_materials_view_mode', mode);
    } catch {
      // Ignore
    }
  };

  const [previewTarget, setPreviewTarget] = useState<Material | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [sortField, setSortField] = useState<'item' | 'price' | 'vendor' | 'date'>('date');
  const [sortAsc, setSortAsc] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  // Filter & Search
  const filteredMaterials = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    return materials.filter((m) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        m.item.value.toLowerCase().includes(q) ||
        m.vendor.value.toLowerCase().includes(q) ||
        m.sku.toLowerCase().includes(q) ||
        m.company.value.toLowerCase().includes(q) ||
        (m.project || '').toLowerCase().includes(q);

      let matchesQuickFilter = true;
      if (quickFilter === 'gst') {
        matchesQuickFilter = m.gst.isGSTInvoice;
      } else if (quickFilter === 'non-gst') {
        matchesQuickFilter = !m.gst.isGSTInvoice;
      } else if (quickFilter === 'this-month') {
        const dt = m.createdAt ? new Date(m.createdAt) : null;
        matchesQuickFilter = Boolean(
          dt &&
            !Number.isNaN(dt.getTime()) &&
            dt.getMonth() === currentMonth &&
            dt.getFullYear() === currentYear
        );
      }

      return matchesSearch && matchesQuickFilter;
    });
  }, [materials, searchQuery, quickFilter]);

  // Sorting — default is newest first (by createdAt)
  const sortedMaterials = useMemo(() => {
    return [...filteredMaterials].sort((a, b) => {
      let comparison = 0;
      if (sortField === 'item') {
        comparison = a.item.value.localeCompare(b.item.value);
      } else if (sortField === 'vendor') {
        comparison = a.vendor.value.localeCompare(b.vendor.value);
      } else if (sortField === 'price') {
        const totalA = (a.price.value ?? 0) * (a.quantity.value.value ?? 0);
        const totalB = (b.price.value ?? 0) * (b.quantity.value.value ?? 0);
        comparison = totalA - totalB;
      } else if (sortField === 'date') {
        const dateA = new Date(a.createdAt || '').getTime();
        const dateB = new Date(b.createdAt || '').getTime();
        comparison = dateA - dateB;
      }
      return sortAsc ? comparison : -comparison;
    });
  }, [filteredMaterials, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sortedMaterials.length / PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, quickFilter, sortField, sortAsc]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedMaterials = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return sortedMaterials.slice(start, start + PAGE_SIZE);
  }, [sortedMaterials, currentPage]);

  // Recent Invoices / Records for Right Soft-Lime Panel (up to 3 stacked cards)
  const recentCards = useMemo(() => {
    if (purchases.length > 0) {
      const grouped: { id: string; title: string; subtitle: string; amount: string; tag: string }[] = [];
      const seenKeys = new Set<string>();

      for (const p of purchases) {
        const invKey = p.invoiceNumber?.trim() || p.id;
        if (seenKeys.has(invKey)) continue;
        seenKeys.add(invKey);
        const total = p.netAmount ?? ((p.totalPrice ?? (p.unitPrice || 0) * (p.quantity || 0)) + (p.gstAmount || 0));
        grouped.push({
          id: p.id,
          title: p.invoiceNumber?.trim() ? `INV #${p.invoiceNumber.trim()}` : p.item || 'Purchase Entry',
          subtitle: `${p.vendor || 'Direct Entry'} · ${p.date || p.createdAt?.split('T')[0] || 'Today'}`,
          amount: `₹${Math.round(total).toLocaleString('en-IN')}`,
          tag: p.isGSTInvoice ? 'GST' : 'STD',
        });
        if (grouped.length >= 3) break;
      }
      return grouped;
    }

    return materials.slice(0, 3).map((m, idx) => {
      const sub = (m.price.value ?? 0) * (m.quantity.value.value ?? 0);
      const gst = m.gst.isGSTInvoice && m.gst.rate !== null ? (sub * m.gst.rate) / 100 : 0;
      return {
        id: m.id,
        title: m.invoiceNumber?.trim() ? `INV #${m.invoiceNumber.trim()}` : m.item.value || `Invoice ${idx + 1}`,
        subtitle: `${m.vendor.value || m.company.value || 'PW'} · ${m.createdAt?.split('T')[0] || 'Saved'}`,
        amount: m.price.value !== null && m.quantity.value.value !== null ? `₹${Math.round(sub + gst).toLocaleString('en-IN')}` : '₹--',
        tag: m.gst.isGSTInvoice ? 'GST' : 'STD',
      };
    });
  }, [purchases, materials]);

  const toggleSort = (field: 'item' | 'price' | 'vendor' | 'date') => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(field !== 'date');
    }
  };

  const hasRecords = materials.length > 0;

  return (
    <section className="bento-materials-grid">
      {/* Left Main Column */}
      <div className="bento-materials-main">
        {/* Section Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            borderBottom: '2px solid var(--color-border)',
            paddingBottom: '14px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '22px', margin: 0 }}>MATERIALS</h2>
              <span className="badge badge-pink tabular-nums">
                {materials.length} {materials.length === 1 ? 'RECORD' : 'RECORDS'}
              </span>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px', marginBottom: 0 }}>
              Filter, inspect, and audit captured inventory entries.
            </p>
          </div>

          <button
            type="button"
            disabled={isReadOnlyViewer}
            onClick={() => {
              if (!isReadOnlyViewer) onOpenAdd();
            }}
            title={isReadOnlyViewer ? 'View-only access — contact an admin to add materials' : 'Add material'}
            className="btn btn-primary"
            style={{ minHeight: '42px', height: '42px', padding: '0 16px', fontSize: '12px' }}
          >
            <Plus size={15} strokeWidth={2.5} />
            <span style={{ whiteSpace: 'nowrap' }}>ADD MATERIAL</span>
          </button>
        </div>

        {/* Search, Filter Buttons, View Switch & Pagination Arrows */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              width: '100%',
            }}
          >
            {/* Sharp Bordered Search Input */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: hasRecords ? '#FFFFFF' : 'var(--bg-surface-subtle)',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '0 12px',
                minHeight: '42px',
                height: '42px',
                flex: '1 1 220px',
                minWidth: 0,
                opacity: hasRecords ? 1 : 0.65,
              }}
            >
              <Search size={15} color="#1E293B" strokeWidth={2.3} style={{ flexShrink: 0 }} />
              <input
                type="text"
                disabled={!hasRecords}
                placeholder="Search item, vendor, or SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  fontSize: '12px',
                  width: '100%',
                  minWidth: 0,
                  color: 'var(--text-primary)',
                  cursor: hasRecords ? 'text' : 'not-allowed',
                }}
              />
            </div>

            {/* Pagination Arrows (< >) & View Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              {hasRecords && sortedMaterials.length > 0 && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="btn-icon"
                    style={{
                      width: '36px',
                      height: '36px',
                      background: 'var(--accent-pink)',
                      opacity: currentPage <= 1 ? 0.45 : 1,
                    }}
                    title="Previous page"
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={16} strokeWidth={2.5} />
                  </button>
                  <span
                    className="tabular-nums"
                    style={{ fontSize: '11px', fontWeight: 700, padding: '0 6px', whiteSpace: 'nowrap' }}
                  >
                    {currentPage}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="btn-icon"
                    style={{
                      width: '36px',
                      height: '36px',
                      background: 'var(--accent-pink)',
                      opacity: currentPage >= totalPages ? 0.45 : 1,
                    }}
                    title="Next page"
                    aria-label="Next page"
                  >
                    <ChevronRight size={16} strokeWidth={2.5} />
                  </button>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  background: '#FFFFFF',
                  borderRadius: '2px',
                  border: '2px solid var(--color-border)',
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  disabled={!hasRecords}
                  onClick={() => handleSetViewMode('table')}
                  style={{
                    width: '38px',
                    height: '38px',
                    background: viewMode === 'table' ? 'var(--accent-lime)' : '#FFFFFF',
                    color: '#1E293B',
                    border: 'none',
                    borderRight: '2px solid var(--color-border)',
                    cursor: hasRecords ? 'pointer' : 'not-allowed',
                    opacity: hasRecords ? 1 : 0.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="Table view"
                  aria-label="Table view"
                >
                  <TableIcon size={15} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  disabled={!hasRecords}
                  onClick={() => handleSetViewMode('card')}
                  style={{
                    width: '38px',
                    height: '38px',
                    background: viewMode === 'card' ? 'var(--accent-lime)' : '#FFFFFF',
                    color: '#1E293B',
                    border: 'none',
                    cursor: hasRecords ? 'pointer' : 'not-allowed',
                    opacity: hasRecords ? 1 : 0.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="Card view"
                  aria-label="Card view"
                >
                  <LayoutGrid size={15} strokeWidth={2.2} />
                </button>
              </div>
            </div>
          </div>

          {/* Sharp Filter Buttons: ALL, GST, NON-GST, THIS MONTH */}
          <div className="filter-chips-row">
            {(
              [
                { id: 'all', label: 'ALL' },
                { id: 'gst', label: 'GST' },
                { id: 'non-gst', label: 'NON-GST' },
                { id: 'this-month', label: 'THIS MONTH' },
              ] as { id: QuickFilter; label: string }[]
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                disabled={!hasRecords}
                onClick={() => setQuickFilter(chip.id)}
                className={`filter-chip ${quickFilter === chip.id ? 'active' : ''}`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Neat Compact Empty State (Zero wasted vertical space) */}
        {!hasRecords && (
          <div
            className="bg-graph-paper"
            style={{
              borderRadius: '2px',
              border: '2px solid var(--color-border)',
              padding: '28px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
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
                color: '#1E293B',
              }}
            >
              <Package size={20} strokeWidth={2.2} />
            </div>
            <div>
              <h3 style={{ fontSize: '16px', margin: 0 }}>No Materials Yet</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', maxWidth: '340px', margin: '4px auto 0' }}>
                {isReadOnlyViewer
                  ? 'No material records have been added yet.'
                  : 'Capture an invoice or add a material manually to populate this ledger.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isReadOnlyViewer}
              onClick={() => {
                if (!isReadOnlyViewer) onOpenAdd();
              }}
              className="btn btn-primary btn-sm"
              style={{ minHeight: '40px', padding: '0 18px', marginTop: '2px' }}
            >
              <Plus size={15} strokeWidth={2.5} />
              <span style={{ whiteSpace: 'nowrap' }}>Add Material</span>
            </button>
          </div>
        )}

        {/* Card-Based Layout */}
        {viewMode === 'card' && hasRecords && (
          sortedMaterials.length === 0 ? (
            <div
              style={{
                border: '2px solid var(--color-border)',
                padding: '24px 16px',
                textAlign: 'center',
                color: 'var(--text-secondary)',
                fontSize: '12px',
              }}
            >
              No materials match your current filters.
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setQuickFilter('all');
                }}
                className="btn btn-secondary btn-sm"
                style={{ display: 'inline-flex', marginLeft: '10px', minHeight: '36px' }}
              >
                Clear Filters
              </button>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: '12px',
                width: '100%',
                minWidth: 0,
              }}
            >
              {paginatedMaterials.map((material) => (
                <MaterialCard
                  key={material.id}
                  material={material}
                  onCommit={onCommit}
                  onDelete={onDelete}
                  onDuplicate={onDuplicate}
                  onUpdateField={onUpdateField}
                  onViewPhoto={(mat) => setPreviewTarget(mat)}
                  isReadOnlyViewer={isReadOnlyViewer}
                />
              ))}
            </div>
          )
        )}

        {/* Table-Based Layout */}
        {viewMode === 'table' && hasRecords && (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '2px',
              border: '2px solid var(--color-border)',
              width: '100%',
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            {sortedMaterials.length === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '12px' }}>
                No materials match your search criteria.
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setQuickFilter('all');
                  }}
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', marginLeft: '10px', minHeight: '36px' }}
                >
                  Clear Filters
                </button>
              </div>
            ) : (
              <div className="table-scroll-container">
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '780px' }}>
                  <thead>
                    <tr
                      style={{
                        background: 'var(--accent-lavender-soft)',
                        borderBottom: '2px solid var(--color-border)',
                        fontSize: '11px',
                        textTransform: 'uppercase',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <th style={{ padding: '11px 10px', fontWeight: 700, textAlign: 'center', width: '54px' }}>Photo</th>
                      <th onClick={() => toggleSort('item')} style={{ padding: '11px 12px', fontWeight: 700, cursor: 'pointer', userSelect: 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>Material Item</span>
                          <ArrowUpDown size={12} strokeWidth={2.3} />
                        </div>
                      </th>
                      <th onClick={() => toggleSort('vendor')} style={{ padding: '11px 12px', fontWeight: 700, cursor: 'pointer', userSelect: 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>Vendor</span>
                          <ArrowUpDown size={12} strokeWidth={2.3} />
                        </div>
                      </th>
                      <th onClick={() => toggleSort('price')} style={{ padding: '11px 12px', fontWeight: 700, cursor: 'pointer', textAlign: 'right', userSelect: 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                          <span>Total (₹)</span>
                          <ArrowUpDown size={12} strokeWidth={2.3} />
                        </div>
                      </th>
                      <th style={{ padding: '11px 12px', fontWeight: 700 }}>Qty</th>
                      <th style={{ padding: '11px 12px', fontWeight: 700 }}>Tax</th>
                      <th style={{ padding: '11px 12px', fontWeight: 700 }}>Brand</th>
                      <th onClick={() => toggleSort('date')} style={{ padding: '11px 12px', fontWeight: 700, cursor: 'pointer', userSelect: 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <span>Date</span>
                          <ArrowUpDown size={12} strokeWidth={2.3} />
                        </div>
                      </th>
                      <th style={{ padding: '11px 12px', fontWeight: 700, textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedMaterials.map((mat) => {
                      const hasPrice = mat.price.value !== null;
                      const hasQty = mat.quantity.value.value !== null;
                      const sub = (mat.price.value ?? 0) * (mat.quantity.value.value ?? 0);
                      const gst = mat.gst.isGSTInvoice && mat.gst.rate !== null ? (sub * mat.gst.rate) / 100 : 0;
                      const net = sub + gst;
                      const displayDate = mat.createdAt
                        ? new Date(mat.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })
                        : '—';

                      return (
                        <tr
                          key={mat.id}
                          style={{
                            borderBottom: '1px solid var(--color-border-subtle)',
                            fontSize: '12px',
                            backgroundColor: '#FFFFFF',
                            transition: 'background-color 0.1s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-surface-subtle)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
                        >
                          <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                            <PhotoThumbnail
                              photoUrl={mat.photoUrl}
                              alt={mat.item.value}
                              size={32}
                              onClick={() => setPreviewTarget(mat)}
                            />
                          </td>

                          <td style={{ padding: '10px 12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{mat.item.value}</span>
                              {mat.item.source === 'ai' && (
                                <ConfidenceBadge
                                  confidence={mat.item.confidence}
                                  score={mat.item.confidenceScore}
                                  showIconOnly
                                />
                              )}
                              {mat.project && (
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    padding: '1px 5px',
                                    borderRadius: '2px',
                                    background: 'var(--accent-sky)',
                                    border: '1px solid var(--color-border)',
                                    color: '#1E293B',
                                  }}
                                >
                                  {mat.project}
                                </span>
                              )}
                            </div>
                          </td>

                          <td style={{ padding: '10px 12px', color: mat.vendor.value ? 'var(--text-primary)' : '#94A3B8' }}>
                            {mat.vendor.value || '—'}
                          </td>

                          <td className="tabular-nums" style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: hasPrice && hasQty ? 'var(--text-primary)' : '#94A3B8' }}>
                            {hasPrice && hasQty ? `₹${net.toLocaleString('en-IN')}` : '₹--'}
                          </td>

                          <td className="tabular-nums" style={{ padding: '10px 12px', color: hasQty ? 'var(--text-secondary)' : '#94A3B8' }}>
                            {hasQty ? `${mat.quantity.value.value} ${mat.quantity.value.unit}` : '—'}
                          </td>

                          <td style={{ padding: '8px 12px' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                fontSize: '10px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '2px',
                                background: mat.gst.rate !== null && mat.gst.isGSTInvoice ? 'var(--accent-mint)' : 'var(--bg-surface-subtle)',
                                color: mat.gst.rate !== null && mat.gst.isGSTInvoice ? '#065F46' : '#475569',
                                border: '1.5px solid var(--color-border)',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {mat.gst.rate !== null
                                ? mat.gst.isGSTInvoice
                                  ? `GST ${mat.gst.rate}%`
                                  : `${mat.gst.rate}% Exempt`
                                : '—'}
                            </span>
                          </td>

                          <td style={{ padding: '10px 12px', color: mat.company.value ? 'var(--text-secondary)' : '#94A3B8', fontSize: '11px' }}>
                            {mat.company.value || '—'}
                          </td>

                          <td className="tabular-nums" style={{ padding: '10px 12px', color: 'var(--text-secondary)', fontSize: '11px' }}>
                            {displayDate}
                          </td>

                          <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                              <button
                                type="button"
                                onClick={() => setPreviewTarget(mat)}
                                className="btn-icon"
                                style={{ width: '34px', height: '34px', color: mat.photoUrl ? '#1E293B' : '#94A3B8' }}
                                title={mat.photoUrl ? 'View original photo' : 'No photo attached'}
                                aria-label="View photo"
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                  <circle cx="12" cy="12" r="3" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                disabled={isReadOnlyViewer}
                                onClick={() => {
                                  if (!isReadOnlyViewer && window.confirm(`Delete "${mat.item.value}"?\n\nThis action cannot be undone.`)) {
                                    onDelete(mat.id);
                                  }
                                }}
                                className="btn-icon"
                                style={{
                                  width: '34px',
                                  height: '34px',
                                  color: '#1E293B',
                                  opacity: isReadOnlyViewer ? 0.45 : 1,
                                  cursor: isReadOnlyViewer ? 'not-allowed' : 'pointer',
                                }}
                                title={isReadOnlyViewer ? 'View-only access' : 'Delete item'}
                                aria-label="Delete item"
                              >
                                <Trash2 size={13} strokeWidth={2.2} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Side Column: Soft Lime Accent Panel — Recent Invoices / Quick Actions */}
      <aside className="bento-materials-side">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '2px solid var(--color-border)',
              paddingBottom: '10px',
            }}
          >
            <h3 style={{ fontSize: '15px', margin: 0 }}>RECENT INVOICES</h3>
            <FileText size={16} strokeWidth={2.3} color="#1E293B" />
          </div>

          {recentCards.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {recentCards.map((inv) => (
                <div
                  key={inv.id}
                  className="bento-featured-shadow"
                  style={{
                    background: '#FFFFFF',
                    border: '2px solid var(--color-border)',
                    borderRadius: '2px',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={inv.title}
                    >
                      {inv.title}
                    </span>
                    <span
                      className="badge"
                      style={{
                        fontSize: '10px',
                        padding: '1px 6px',
                        background: inv.tag === 'GST' ? 'var(--accent-mint)' : 'var(--accent-lavender-soft)',
                      }}
                    >
                      {inv.tag}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span
                      style={{
                        fontSize: '11px',
                        color: 'var(--text-secondary)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {inv.subtitle}
                    </span>
                    <strong className="tabular-nums" style={{ fontSize: '13px', flexShrink: 0 }}>
                      {inv.amount}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div
                className="bento-featured-shadow"
                style={{
                  background: '#FFFFFF',
                  border: '2px solid var(--color-border)',
                  borderRadius: '2px',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <strong style={{ fontSize: '12px', textTransform: 'uppercase' }}>No Invoices Recorded</strong>
                <p style={{ fontSize: '11px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45 }}>
                  Recent scanned bills and purchase summaries will appear here automatically.
                </p>
              </div>

              <button
                type="button"
                disabled={isReadOnlyViewer}
                onClick={() => onNavigate?.('/capture')}
                className="btn btn-secondary"
                style={{ width: '100%', height: '40px', fontSize: '11px' }}
              >
                <span>SCAN NEW BILL</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (onNavigate) {
              onNavigate('/export');
            } else {
              setSearchQuery('');
              setQuickFilter('all');
            }
          }}
          className="btn btn-secondary"
          style={{ width: '100%', height: '42px', fontSize: '12px' }}
        >
          <span>{onNavigate ? 'VIEW ALL EXPORTS' : 'SHOW ALL RECORDS'}</span>
          <ArrowRight size={14} strokeWidth={2.5} />
        </button>
      </aside>

      {/* Full Photo & Document Preview Modal */}
      <PhotoPreviewModal
        isOpen={Boolean(previewTarget)}
        onClose={() => setPreviewTarget(null)}
        photoUrl={previewTarget?.photoUrl}
        title={previewTarget?.item.value || 'Material Photo'}
        sku={previewTarget?.sku}
        vendor={previewTarget?.vendor.value}
        date={previewTarget?.createdAt?.split('T')[0]}
      />
    </section>
  );
};
