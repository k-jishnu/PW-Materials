// src/components/UI/BentoSelect.tsx
import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export interface BentoSelectOption {
  value: string;
  label: string;
}

interface BentoSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: BentoSelectOption[];
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
}

export const BentoSelect: React.FC<BentoSelectProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  className = '',
  style,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  const selectId = id || generatedId;

  const selectedOption = options.find((opt) => opt.value === value);
  const displayLabel = selectedOption ? selectedOption.label : placeholder;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelect = (val: string) => {
    onChange(val);
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: '100%',
        minWidth: 0,
        ...style,
      }}
      className={`bento-select-container ${className}`}
    >
      {/* Hidden native select for accessibility and automated form compatibility */}
      <select
        id={selectId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
          opacity: 0,
          pointerEvents: 'none',
        }}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {/* Custom Neo-Brutalism Trigger Button */}
      <button
        type="button"
        id={`${selectId}-button`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(!isOpen)}
        style={{
          width: '100%',
          height: '40px',
          background: '#FFFFFF',
          border: '2px solid var(--color-border)',
          borderRadius: '2px',
          padding: '0 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontFamily: 'var(--font-mono)',
          fontSize: '12px',
          fontWeight: 600,
          color: 'var(--text-primary)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          boxShadow: isOpen ? '2px 2px 0 var(--color-border)' : 'none',
          transition: 'all 0.12s ease',
          textAlign: 'left',
          userSelect: 'none',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            flex: 1,
          }}
        >
          {displayLabel}
        </span>
        <ChevronDown
          size={15}
          strokeWidth={2.3}
          style={{
            flexShrink: 0,
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.18s ease',
            color: '#1E293B',
          }}
        />
      </button>

      {/* Floating Neo-Brutalism Dropdown List */}
      {isOpen && (
        <ul
          role="listbox"
          aria-labelledby={`${selectId}-button`}
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 120,
            background: '#FFFFFF',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            boxShadow: '4px 4px 0 var(--color-border)',
            maxHeight: '220px',
            overflowY: 'auto',
            padding: 0,
            margin: 0,
            listStyle: 'none',
            boxSizing: 'border-box',
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <li
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(opt.value)}
                onMouseEnter={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-surface-subtle)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!isSelected) {
                    e.currentTarget.style.backgroundColor = '#FFFFFF';
                  }
                }}
                style={{
                  padding: '9px 12px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '12px',
                  fontWeight: isSelected ? 700 : 500,
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  borderBottom: '1px solid #E2E8F0',
                  background: isSelected ? 'var(--accent-lime)' : '#FFFFFF',
                  transition: 'background-color 0.1s ease',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {opt.label}
                </span>
                {isSelected && (
                  <Check size={14} strokeWidth={2.8} color="#1E293B" style={{ flexShrink: 0 }} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
