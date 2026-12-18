// src/components/Analytics/SpendAnalyticsDashboard.tsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  FolderKanban,
  Building2,
  TrendingUp,
} from 'lucide-react';
import { PurchaseRecord, ProjectBudget } from '@/types';
import { preferencesService } from '@/services/preferencesService';
import { useToast } from '@/components/Toast/ToastContext';

interface SpendAnalyticsDashboardProps {
  purchases: PurchaseRecord[];
  isReadOnlyViewer?: boolean;
}

const getRecordNet = (r: PurchaseRecord): number => {
  if (typeof r.netAmount === 'number' && !Number.isNaN(r.netAmount)) return r.netAmount;
  const sub =
    typeof r.totalPrice === 'number' && !Number.isNaN(r.totalPrice)
      ? r.totalPrice
      : (Number(r.unitPrice) || 0) * (Number(r.quantity) || 0);
  return sub + (Number(r.gstAmount) || 0);
};

const getRecordGst = (r: PurchaseRecord): number => {
  if (!r.isGSTInvoice) return 0;
  if (typeof r.gstAmount === 'number' && !Number.isNaN(r.gstAmount)) return r.gstAmount;
  const sub = (Number(r.unitPrice) || 0) * (Number(r.quantity) || 0);
  return (sub * (Number(r.gstRate) || 0)) / 100;
};

export const SpendAnalyticsDashboard: React.FC<SpendAnalyticsDashboardProps> = ({
  purchases,
  isReadOnlyViewer = false,
}) => {
  const { showToast } = useToast();
  const [projects, setProjects] = useState<ProjectBudget[]>(() => preferencesService.getPreferences().projects);
  const [isAddingBudget, setIsAddingBudget] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formBudget, setFormBudget] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const unsub = preferencesService.subscribe((next) => {
      setProjects(next.projects);
    });
    return unsub;
  }, []);

  // 1. Overall KPIs
  const summary = useMemo(() => {
    let totalNet = 0;
    let totalGst = 0;
    const billKeys = new Set<string>();

    purchases.forEach((p) => {
      totalNet += getRecordNet(p);
      totalGst += getRecordGst(p);
      billKeys.add(p.invoiceNumber?.trim() || p.id);
    });

    const totalBudgetCap = projects.reduce((acc, p) => acc + (Number(p.budget) || 0), 0);
    const avgBill = billKeys.size > 0 ? totalNet / billKeys.size : 0;

    return {
      totalNet,
      totalGst,
      totalBudgetCap,
      avgBill,
      billCount: billKeys.size,
    };
  }, [purchases, projects]);

  // 2. Project Spend Rollup (merges configured budgets + actual spend per project)
  const projectRows = useMemo(() => {
    const spendByProject = new Map<string, { displayName: string; spent: number; count: number }>();

    purchases.forEach((p) => {
      const rawName = (p.project || '').trim();
      const key = rawName ? rawName.toLowerCase() : '__unassigned__';
      const net = getRecordNet(p);
      const prev = spendByProject.get(key);
      if (prev) {
        prev.spent += net;
        prev.count += 1;
      } else {
        spendByProject.set(key, {
          displayName: rawName || 'Unassigned / General',
          spent: net,
          count: 1,
        });
      }
    });

    const rows: {
      id: string;
      name: string;
      budget: number;
      spent: number;
      count: number;
      isConfigured: boolean;
      isUnassigned: boolean;
    }[] = [];

    const matchedKeys = new Set<string>();

    projects.forEach((proj) => {
      const key = proj.name.trim().toLowerCase();
      matchedKeys.add(key);
      const actual = spendByProject.get(key);
      rows.push({
        id: proj.id,
        name: proj.name,
        budget: proj.budget,
        spent: actual?.spent || 0,
        count: actual?.count || 0,
        isConfigured: true,
        isUnassigned: false,
      });
    });

    spendByProject.forEach((val, key) => {
      if (!matchedKeys.has(key)) {
        rows.push({
          id: `auto-${key}`,
          name: val.displayName,
          budget: 0,
          spent: val.spent,
          count: val.count,
          isConfigured: false,
          isUnassigned: key === '__unassigned__',
        });
      }
    });

    return rows.sort((a, b) => Number(b.isConfigured) - Number(a.isConfigured) || b.spent - a.spent);
  }, [purchases, projects]);

  // 3. Top Vendors Breakdown
  const vendorBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; total: number; gst: number; count: number }>();
    purchases.forEach((p) => {
      const name = (p.vendor || '').trim() || 'Direct / Unspecified';
      const key = name.toLowerCase();
      const net = getRecordNet(p);
      const gst = getRecordGst(p);
      const prev = map.get(key);
      if (prev) {
        prev.total += net;
        prev.gst += gst;
        prev.count += 1;
      } else {
        map.set(key, { name, total: net, gst, count: 1 });
      }
    });
    const list = Array.from(map.values()).sort((a, b) => b.total - a.total).slice(0, 5);
    const maxVal = list[0]?.total || 1;
    return list.map((v) => ({ ...v, pct: Math.max(6, Math.round((v.total / maxVal) * 100)) }));
  }, [purchases]);

  // 4. Monthly Spend Trend (Last 6 Months)
  const monthlySeries = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; spend: number; gst: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase();
      months.push({ key, label, spend: 0, gst: 0 });
    }
    const lookup = new Map(months.map((m) => [m.key, m]));
    purchases.forEach((p) => {
      const rawDate = (p.date || p.createdAt || '').split('T')[0];
      if (!rawDate || rawDate.length < 7) return;
      const ym = rawDate.slice(0, 7);
      const bucket = lookup.get(ym);
      if (bucket) {
        bucket.spend += getRecordNet(p);
        bucket.gst += getRecordGst(p);
      }
    });
    const peak = Math.max(...months.map((m) => m.spend), 1);
    return months.map((m) => ({
      ...m,
      heightPct: m.spend > 0 ? Math.max(10, Math.round((m.spend / peak) * 100)) : 4,
    }));
  }, [purchases]);

  const startEdit = (row: { id: string; name: string; budget: number; isConfigured: boolean }) => {
    setIsAddingBudget(true);
    setEditingId(row.isConfigured ? row.id : null);
    setFormName(row.name);
    setFormBudget(row.budget > 0 ? String(row.budget) : '');
  };

  const resetForm = () => {
    setIsAddingBudget(false);
    setEditingId(null);
    setFormName('');
    setFormBudget('');
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    const numericBudget = Math.max(0, Number(formBudget) || 0);
    if (!cleanName) {
      showToast('Enter a project or site name.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      let nextProjects: ProjectBudget[];
      if (editingId) {
        nextProjects = projects.map((p) =>
          p.id === editingId ? { ...p, name: cleanName, budget: numericBudget } : p
        );
      } else {
        const existingMatch = projects.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());
        if (existingMatch) {
          nextProjects = projects.map((p) =>
            p.id === existingMatch.id ? { ...p, name: cleanName, budget: numericBudget } : p
          );
        } else {
          nextProjects = [
            ...projects,
            {
              id: `proj-${Date.now()}`,
              name: cleanName,
              budget: numericBudget,
              createdAt: new Date().toISOString(),
            },
          ];
        }
      }
      const res = await preferencesService.saveAndSyncPreferences({ projects: nextProjects });
      setProjects(res.prefs.projects);
      resetForm();
      showToast(
        res.cloudSynced ? 'Project budget saved & synced!' : 'Project budget saved locally.',
        'success'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBudget = async (id: string, name: string) => {
    if (!window.confirm(`Remove budget tracker for "${name}"?\n\nYour material entries will remain intact.`)) {
      return;
    }
    const nextProjects = projects.filter((p) => p.id !== id);
    const res = await preferencesService.saveAndSyncPreferences({ projects: nextProjects });
    setProjects(res.prefs.projects);
    showToast('Project budget removed.', 'info');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%' }}>
      {/* Top Bento KPI Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          border: '2px solid var(--color-border)',
          borderRadius: '2px',
          background: '#FFFFFF',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '16px 18px', borderRight: '2px solid var(--color-border)', borderBottom: '1px solid var(--color-border-subtle)', background: 'var(--accent-lime)' }}>
          <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-primary)', display: 'block' }}>
            Total Net Spend
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700 }}>
            ₹{Math.round(summary.totalNet).toLocaleString('en-IN')}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block' }}>
            Across {purchases.length} {purchases.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        <div style={{ padding: '16px 18px', borderRight: '2px solid var(--color-border)', borderBottom: '1px solid var(--color-border-subtle)' }}>
          <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', display: 'block' }}>
            Input GST Credit
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700 }}>
            ₹{Math.round(summary.totalGst).toLocaleString('en-IN')}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block' }}>
            {summary.totalNet > 0 ? `${((summary.totalGst / summary.totalNet) * 100).toFixed(1)}% of spend` : '0% of spend'}
          </span>
        </div>

        <div style={{ padding: '16px 18px', borderRight: '2px solid var(--color-border)', borderBottom: '1px solid var(--color-border-subtle)' }}>
          <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)', display: 'block' }}>
            Project Budgets
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700 }}>
            {projects.length}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block' }}>
            {summary.totalBudgetCap > 0
              ? `Cap ₹${Math.round(summary.totalBudgetCap).toLocaleString('en-IN')}`
              : 'No caps configured'}
          </span>
        </div>

        <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--color-border-subtle)', background: 'var(--accent-lavender-soft)' }}>
          <span style={{ fontSize: '10px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-primary)', display: 'block' }}>
            Average Bill Size
          </span>
          <span className="font-display tabular-nums" style={{ fontSize: '24px', fontWeight: 700 }}>
            ₹{Math.round(summary.avgBill).toLocaleString('en-IN')}
          </span>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'block' }}>
            {summary.billCount} distinct {summary.billCount === 1 ? 'bill' : 'bills'}
          </span>
        </div>
      </div>

      {/* Main Split Bento Dashboard: Project Budgets (Left) & Spend Analytics (Right) */}
      <div className="bento-analytics-grid">
        {/* Left: Project Budgets Tracker */}
        <div
          style={{
            padding: '22px',
            background: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              borderBottom: '2px solid var(--color-border)',
              paddingBottom: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <FolderKanban size={17} strokeWidth={2.3} />
              <h3 style={{ margin: 0, fontSize: '16px' }}>PROJECT BUDGETS</h3>
            </div>
            {!isReadOnlyViewer && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setFormName('');
                  setFormBudget('');
                  setIsAddingBudget((prev) => !prev);
                }}
                className="btn btn-primary btn-sm"
                style={{ height: '36px' }}
              >
                <Plus size={14} strokeWidth={2.5} />
                <span>{isAddingBudget ? 'Close' : 'Add Budget'}</span>
              </button>
            )}
          </div>

          {isAddingBudget && (
            <form
              onSubmit={handleSaveBudget}
              style={{
                background: 'var(--bg-surface-subtle)',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                {editingId ? 'Update Project Budget' : 'New Project / Site Budget'}
              </div>
              <div className="modal-grid-2col">
                <div>
                  <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                    Project / Site Name
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Tower B Electrical"
                    className="input-base"
                    style={{ height: '38px' }}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>
                    Budget Cap (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formBudget}
                    onChange={(e) => setFormBudget(e.target.value)}
                    placeholder="e.g. 250000"
                    className="input-base"
                    style={{ height: '38px' }}
                    required
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={resetForm} className="btn btn-secondary btn-sm">
                  <X size={13} />
                  <span>Cancel</span>
                </button>
                <button type="submit" disabled={isSaving} className="btn btn-primary btn-sm">
                  <Check size={13} />
                  <span>{isSaving ? 'Saving...' : 'Save Budget'}</span>
                </button>
              </div>
            </form>
          )}

          {projectRows.length === 0 ? (
            <div
              className="bg-graph-paper"
              style={{
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '24px 16px',
                textAlign: 'center',
                fontSize: '12px',
                color: 'var(--text-secondary)',
              }}
            >
              Add a project budget or tag incoming materials to track spending against site caps.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {projectRows.map((row) => {
                const hasCap = row.budget > 0;
                const pct = hasCap ? Math.round((row.spent / row.budget) * 100) : 0;
                const remaining = row.budget - row.spent;
                const statusBg = !hasCap
                  ? 'var(--bg-surface-subtle)'
                  : pct >= 95
                  ? 'var(--accent-danger)'
                  : pct >= 75
                  ? 'var(--accent-amber)'
                  : 'var(--accent-mint)';

                return (
                  <div
                    key={row.id}
                    style={{
                      border: '2px solid var(--color-border)',
                      borderRadius: '2px',
                      padding: '12px 14px',
                      background: '#FFFFFF',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                        <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-primary)' }}>
                          {row.name}
                        </span>
                        <span className="badge" style={{ fontSize: '10px', padding: '1px 6px', background: 'var(--bg-surface-subtle)' }}>
                          {row.count} {row.count === 1 ? 'item' : 'items'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {hasCap && (
                          <span
                            className="badge tabular-nums"
                            style={{
                              fontSize: '10px',
                              padding: '2px 7px',
                              background: statusBg,
                              color: pct >= 95 ? '#991B1B' : '#1E293B',
                            }}
                          >
                            {pct}% USED
                          </span>
                        )}
                        {!isReadOnlyViewer && !row.isUnassigned && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(row)}
                              className="btn-icon"
                              style={{ width: '30px', height: '30px' }}
                              title={row.isConfigured ? 'Edit budget' : 'Set budget cap'}
                              aria-label="Edit budget"
                            >
                              <Edit3 size={12} />
                            </button>
                            {row.isConfigured && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBudget(row.id, row.name)}
                                className="btn-icon"
                                style={{ width: '30px', height: '30px' }}
                                title="Remove budget"
                                aria-label="Remove budget"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {hasCap && (
                      <div
                        style={{
                          width: '100%',
                          height: '12px',
                          background: '#F1F5F9',
                          border: '1.5px solid var(--color-border)',
                          borderRadius: '2px',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(pct > 0 ? 3 : 0, pct))}%`,
                            height: '100%',
                            background: statusBg,
                            borderRight: pct > 0 && pct < 100 ? '1.5px solid var(--color-border)' : 'none',
                            transition: 'width 0.25s ease',
                          }}
                        />
                      </div>
                    )}

                    <div
                      className="tabular-nums"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '11px',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                        flexWrap: 'wrap',
                        gap: '6px',
                      }}
                    >
                      <span>
                        Spent: <strong style={{ color: 'var(--text-primary)' }}>₹{Math.round(row.spent).toLocaleString('en-IN')}</strong>
                      </span>
                      {hasCap ? (
                        <span>
                          {remaining >= 0 ? 'Remaining: ' : 'Over by: '}
                          <strong style={{ color: remaining >= 0 ? '#065F46' : '#991B1B' }}>
                            ₹{Math.round(Math.abs(remaining)).toLocaleString('en-IN')}
                          </strong>
                          {' '}of ₹{Math.round(row.budget).toLocaleString('en-IN')}
                        </span>
                      ) : (
                        <span>No budget cap set</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Top Vendors & Monthly Spend Chart */}
        <div
          style={{
            padding: '22px',
            background: 'var(--bg-surface-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            minWidth: 0,
          }}
        >
          {/* Monthly Trend */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '2px solid var(--color-border)',
                paddingBottom: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <TrendingUp size={16} strokeWidth={2.3} />
                <h3 style={{ margin: 0, fontSize: '15px' }}>6-MONTH SPEND</h3>
              </div>
              <span className="badge badge-lavender" style={{ fontSize: '10px' }}>
                NET ₹
              </span>
            </div>

            <div
              style={{
                background: '#FFFFFF',
                border: '2px solid var(--color-border)',
                borderRadius: '2px',
                padding: '14px 12px 10px',
                display: 'grid',
                gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                gap: '8px',
                alignItems: 'end',
                height: '154px',
              }}
            >
              {monthlySeries.map((m) => (
                <div
                  key={m.key}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    height: '100%',
                    gap: '6px',
                  }}
                  title={`${m.label}: ₹${Math.round(m.spend).toLocaleString('en-IN')} (GST ₹${Math.round(m.gst).toLocaleString('en-IN')})`}
                >
                  <span
                    className="tabular-nums"
                    style={{ fontSize: '9px', fontWeight: 700, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}
                  >
                    {m.spend > 0
                      ? m.spend >= 1000
                        ? `₹${(m.spend / 1000).toFixed(m.spend >= 10000 ? 0 : 1)}k`
                        : `₹${Math.round(m.spend)}`
                      : '—'}
                  </span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '34px',
                      height: `${m.heightPct}%`,
                      minHeight: '6px',
                      background: m.spend > 0 ? 'var(--accent-lime)' : '#E2E8F0',
                      border: '2px solid var(--color-border)',
                      borderRadius: '2px',
                      transition: 'height 0.25s ease',
                    }}
                  />
                  <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {m.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Top Vendors */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '2px solid var(--color-border)',
                paddingBottom: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building2 size={16} strokeWidth={2.3} />
                <h3 style={{ margin: 0, fontSize: '15px' }}>TOP VENDORS</h3>
              </div>
              <span className="badge badge-pink" style={{ fontSize: '10px' }}>
                BY SPEND
              </span>
            </div>

            {vendorBreakdown.length === 0 ? (
              <div
                style={{
                  background: '#FFFFFF',
                  border: '2px solid var(--color-border)',
                  borderRadius: '2px',
                  padding: '16px',
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  textAlign: 'center',
                }}
              >
                Vendor analytics appear as purchases are logged.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {vendorBreakdown.map((v) => (
                  <div
                    key={v.name}
                    style={{
                      background: '#FFFFFF',
                      border: '2px solid var(--color-border)',
                      borderRadius: '2px',
                      padding: '10px 12px',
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
                        title={v.name}
                      >
                        {v.name}
                      </span>
                      <span className="tabular-nums" style={{ fontSize: '12px', fontWeight: 700, flexShrink: 0 }}>
                        ₹{Math.round(v.total).toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div
                      style={{
                        width: '100%',
                        height: '8px',
                        background: '#F1F5F9',
                        border: '1.5px solid var(--color-border)',
                        borderRadius: '2px',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${v.pct}%`,
                          height: '100%',
                          background: 'var(--accent-lavender)',
                        }}
                      />
                    </div>
                    <div className="tabular-nums" style={{ fontSize: '10px', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{v.count} {v.count === 1 ? 'entry' : 'entries'}</span>
                      <span>GST ₹{Math.round(v.gst).toLocaleString('en-IN')}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
