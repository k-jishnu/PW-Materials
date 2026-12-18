// src/components/MaterialsList/MaterialCard.tsx
import React, { useState } from 'react';
import { Material } from '@/types';
import { ConfidenceBadge } from './ConfidenceBadge';
import { Edit3, Copy, Trash2, Eye, Check } from 'lucide-react';
import { PhotoThumbnail } from './PhotoThumbnail';
import { useToast } from '@/components/Toast/ToastContext';

interface MaterialCardProps {
  material: Material;
  onCommit: (id: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onUpdateField: (id: string, field: any, value: any) => void;
  onViewPhoto?: (material: Material) => void;
  isReadOnlyViewer?: boolean;
}

export const MaterialCard: React.FC<MaterialCardProps> = ({
  material,
  onDelete,
  onDuplicate,
  onUpdateField,
  onViewPhoto,
  isReadOnlyViewer = false,
}) => {
  const { showToast } = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [editItem, setEditItem] = useState(material.item.value);
  const [editPrice, setEditPrice] = useState<number | ''>(material.price.value !== null ? material.price.value : '');
  const [editVendor, setEditVendor] = useState(material.vendor.value ?? '');
  const [editCompany, setEditCompany] = useState(material.company.value || 'PW');
  const [editProject, setEditProject] = useState(material.project || '');
  const [editQty, setEditQty] = useState<number | ''>(material.quantity.value.value !== null ? material.quantity.value.value : '');
  const [editUnit, setEditUnit] = useState(material.quantity.value.unit || 'Nos');
  const [editGstRate, setEditGstRate] = useState<number | ''>(material.gst.rate !== null ? material.gst.rate : '');
  const [editIsGst, setEditIsGst] = useState(material.gst.isGSTInvoice);

  const handleSaveEdit = () => {
    onUpdateField(material.id, 'item', editItem);
    onUpdateField(material.id, 'price', editPrice === '' ? null : Number(editPrice));
    onUpdateField(material.id, 'vendor', editVendor.trim());
    onUpdateField(material.id, 'company', editCompany.trim() || 'PW');
    onUpdateField(material.id, 'project', editProject.trim());
    onUpdateField(material.id, 'quantity', {
      value: editQty === '' ? null : Number(editQty),
      unit: editUnit,
    });
    onUpdateField(material.id, 'gst', {
      rate: editGstRate === '' ? null : Number(editGstRate),
      isGSTInvoice: editIsGst,
    });
    setIsEditing(false);
    showToast('Material updated successfully.', 'success');
  };

  const hasPrice = material.price.value !== null;
  const hasQty = material.quantity.value.value !== null;
  const hasVendor = Boolean(material.vendor.value && material.vendor.value.trim());
  const hasGst = material.gst.rate !== null;

  const subTotal = (material.price.value ?? 0) * (material.quantity.value.value ?? 0);
  const gstAmount = material.gst.isGSTInvoice && material.gst.rate !== null
    ? (subTotal * material.gst.rate) / 100
    : 0;
  const netTotal = subTotal + gstAmount;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        position: 'relative',
        borderRadius: '2px',
        border: '2px solid var(--color-border)',
        padding: '16px',
        background: '#FFFFFF',
      }}
    >
      {/* Top Bar: SKU + AI Confidence + Photo thumbnail */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            className="mono"
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '2px 8px',
              background: 'var(--accent-lime)',
              borderRadius: '2px',
              color: '#1E293B',
              border: '2px solid var(--color-border)',
            }}
          >
            {material.sku}
          </span>
          {material.item.source === 'ai' && (
            <ConfidenceBadge
              confidence={material.item.confidence}
              score={material.item.confidenceScore}
            />
          )}
        </div>

        <PhotoThumbnail
          photoUrl={material.photoUrl}
          alt={material.item.value}
          size={36}
          onClick={() => onViewPhoto?.(material)}
        />
      </div>

      {isEditing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div>
            <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Item Description
            </label>
            <input
              type="text"
              value={editItem}
              onChange={(e) => setEditItem(e.target.value)}
              className="input-base"
              style={{ height: '40px', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Unit Rate (₹)
              </label>
              <input
                type="number"
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="Enter unit rate"
                className="input-base"
                style={{ height: '40px', fontSize: '13px' }}
              />
            </div>
            <div>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Quantity &amp; Unit
              </label>
              <div style={{ display: 'flex', gap: '4px' }}>
                <input
                  type="number"
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="Qty"
                  className="input-base"
                  style={{ height: '40px', fontSize: '13px', flex: 1 }}
                />
                <input
                  type="text"
                  value={editUnit}
                  onChange={(e) => setEditUnit(e.target.value)}
                  className="input-base"
                  style={{ height: '40px', fontSize: '13px', width: '60px' }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Vendor / Brand
              </label>
              <input
                type="text"
                value={editVendor}
                onChange={(e) => setEditVendor(e.target.value)}
                placeholder="Manufacturer / Brand"
                className="input-base"
                style={{ height: '40px', fontSize: '13px' }}
              />
            </div>
            <div>
              <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                Company Ref
              </label>
              <input
                type="text"
                value={editCompany}
                onChange={(e) => setEditCompany(e.target.value)}
                placeholder="PW"
                className="input-base"
                style={{ height: '40px', fontSize: '13px' }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              Project / Site (Optional)
            </label>
            <input
              type="text"
              value={editProject}
              onChange={(e) => setEditProject(e.target.value)}
              placeholder="e.g. Tower B Electrical"
              className="input-base"
              style={{ height: '40px', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="checkbox"
                id={`gst-toggle-${material.id}`}
                checked={editIsGst}
                onChange={(e) => setEditIsGst(e.target.checked)}
                style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: '#1E293B' }}
              />
              <label htmlFor={`gst-toggle-${material.id}`} style={{ fontSize: '12px', fontWeight: 700 }}>
                GST Invoice
              </label>
            </div>
            {editIsGst && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <label style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Rate (%):</label>
                <input
                  type="number"
                  value={editGstRate}
                  onChange={(e) => setEditGstRate(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="18"
                  style={{
                    width: '72px',
                    padding: '6px 8px',
                    borderRadius: '2px',
                    border: '2px solid var(--color-border)',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
            <button
              onClick={() => setIsEditing(false)}
              className="btn btn-secondary"
              style={{ flex: 1, height: '38px', fontSize: '12px' }}
            >
              Cancel
            </button>
            <button
              onClick={handleSaveEdit}
              className="btn btn-primary"
              style={{ flex: 1, height: '38px', fontSize: '12px' }}
            >
              <Check size={14} />
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <h4 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)', flex: 1, margin: 0 }}>
              {material.item.value}
            </h4>
            <div style={{ textAlign: 'right' }}>
              <div className="font-display tabular-nums" style={{ fontSize: '18px', fontWeight: 700, color: '#1E293B', whiteSpace: 'nowrap' }}>
                {hasPrice && hasQty ? `₹${netTotal.toLocaleString('en-IN')}` : '₹--'}
              </div>
              <div className="tabular-nums" style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                {hasPrice ? `Rate: ₹${material.price.value!.toLocaleString('en-IN')}` : 'Rate: —'}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              paddingTop: '8px',
              borderTop: '2px solid var(--color-border-subtle)',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Vendor:</span>
              <span style={{ color: hasVendor ? 'var(--text-primary)' : '#94A3B8', fontWeight: 700 }}>
                {hasVendor ? material.vendor.value : '—'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Quantity:</span>
              <span className="tabular-nums" style={{ color: hasQty ? 'var(--text-primary)' : '#94A3B8', fontWeight: 700 }}>
                {hasQty ? `${material.quantity.value.value} ${material.quantity.value.unit}` : '—'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>GST Tax:</span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: '2px',
                  background: hasGst && material.gst.isGSTInvoice ? 'var(--accent-mint)' : 'var(--bg-surface-subtle)',
                  color: hasGst && material.gst.isGSTInvoice ? '#065F46' : '#475569',
                  border: '1.5px solid var(--color-border)',
                }}
              >
                {hasGst
                  ? material.gst.isGSTInvoice
                    ? `GST ${material.gst.rate}% (+₹${gstAmount.toLocaleString('en-IN')})`
                    : `${material.gst.rate}% Exempt`
                  : '—'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Brand / Mfr:</span>
              <span style={{ color: material.company.value && material.company.value !== 'PW' ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: 700, fontSize: '11px' }}>
                {material.company.value || '—'}
              </span>
            </div>

            {material.project && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Project / Site:</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '11px' }}>
                  {material.project}
                </span>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: '6px',
              paddingTop: '10px',
              borderTop: '2px solid var(--color-border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => onViewPhoto?.(material)}
              className="btn-icon"
              style={{ width: '40px', height: '40px', color: material.photoUrl ? '#1E293B' : '#94A3B8' }}
              title={material.photoUrl ? 'View original photo' : 'No photo attached'}
              aria-label="View photo"
            >
              <Eye size={15} strokeWidth={2.2} />
            </button>

            <button
              type="button"
              disabled={isReadOnlyViewer}
              onClick={() => {
                if (!isReadOnlyViewer) setIsEditing(true);
              }}
              className="btn-icon"
              style={{ width: '40px', height: '40px', opacity: isReadOnlyViewer ? 0.45 : 1, cursor: isReadOnlyViewer ? 'not-allowed' : 'pointer' }}
              title={isReadOnlyViewer ? 'View-only access' : 'Edit item'}
              aria-label="Edit item"
            >
              <Edit3 size={15} strokeWidth={2.2} />
            </button>

            <button
              type="button"
              disabled={isReadOnlyViewer}
              onClick={() => {
                if (!isReadOnlyViewer) onDuplicate(material.id);
              }}
              className="btn-icon"
              style={{ width: '40px', height: '40px', opacity: isReadOnlyViewer ? 0.45 : 1, cursor: isReadOnlyViewer ? 'not-allowed' : 'pointer' }}
              title={isReadOnlyViewer ? 'View-only access' : 'Duplicate item'}
              aria-label="Duplicate item"
            >
              <Copy size={15} strokeWidth={2.2} />
            </button>

            <button
              type="button"
              disabled={isReadOnlyViewer}
              onClick={() => {
                if (!isReadOnlyViewer && window.confirm(`Delete "${material.item.value}"?\n\nThis action cannot be undone.`)) {
                  onDelete(material.id);
                }
              }}
              className="btn-icon"
              style={{ width: '40px', height: '40px', color: '#1E293B', opacity: isReadOnlyViewer ? 0.45 : 1, cursor: isReadOnlyViewer ? 'not-allowed' : 'pointer' }}
              title={isReadOnlyViewer ? 'View-only access' : 'Delete item'}
              aria-label="Delete item"
            >
              <Trash2 size={15} strokeWidth={2.2} />
            </button>
          </div>
        </>
      )}
    </div>
  );
};
