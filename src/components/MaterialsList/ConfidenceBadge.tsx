// src/components/MaterialsList/ConfidenceBadge.tsx
import React from 'react';
import { ConfidenceLevel } from '@/types';
import { Check, AlertTriangle, XCircle, HelpCircle } from 'lucide-react';

interface ConfidenceBadgeProps {
  confidence: ConfidenceLevel;
  score?: number;
  labelOverride?: string;
  showIconOnly?: boolean;
}

export const ConfidenceBadge: React.FC<ConfidenceBadgeProps> = ({
  confidence,
  score,
  labelOverride,
  showIconOnly = false,
}) => {
  const configs: Record<
    ConfidenceLevel,
    { label: string; bg: string; text: string; icon: React.ReactNode }
  > = {
    high: {
      label: 'Likely Accurate',
      bg: 'var(--accent-mint)',
      text: '#065F46',
      icon: <Check size={12} strokeWidth={2.5} />,
    },
    medium: {
      label: 'Review Recommended',
      bg: 'var(--accent-amber)',
      text: '#1E293B',
      icon: <AlertTriangle size={12} strokeWidth={2.5} />,
    },
    low: {
      label: 'Verify Before Saving',
      bg: 'var(--accent-danger)',
      text: '#991B1B',
      icon: <XCircle size={12} strokeWidth={2.5} />,
    },
    unknown: {
      label: 'Manual Entry Needed',
      bg: '#FFFFFF',
      text: '#1E293B',
      icon: <HelpCircle size={12} strokeWidth={2.5} />,
    },
  };

  const badge = configs[confidence] || configs.unknown;
  const scorePercent = score ? `${Math.round(score * 100)}%` : '';

  return (
    <span
      title={`AI Confidence: ${confidence.toUpperCase()} ${scorePercent ? `(${scorePercent})` : ''} - ${badge.label}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: showIconOnly ? '3px 6px' : '2px 7px',
        borderRadius: '2px',
        fontSize: '10px',
        fontWeight: 700,
        backgroundColor: badge.bg,
        color: badge.text,
        border: '1.5px solid var(--color-border)',
        whiteSpace: 'nowrap',
        userSelect: 'none',
      }}
      role="img"
      aria-label={`${confidence} confidence: ${badge.label}`}
    >
      <span>{badge.icon}</span>
      {!showIconOnly && (
        <span>
          {labelOverride || (score ? `${scorePercent}` : badge.label)}
        </span>
      )}
    </span>
  );
};
