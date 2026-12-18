import React from 'react';

interface BentoUserAvatarProps {
  initial: string;
  role?: string;
  size?: number;
  showStatusDot?: boolean;
  isApproved?: boolean;
}

export const BentoUserAvatar: React.FC<BentoUserAvatarProps> = ({
  initial,
  role = 'VIEWER',
  size = 30,
  showStatusDot = true,
  isApproved = true,
}) => {
  const normalizedRole = role.toUpperCase();
  const primaryFill =
    normalizedRole === 'ROOT_ADMIN'
      ? '#FBCFE8'
      : normalizedRole === 'ADMIN'
      ? '#D9F99D'
      : normalizedRole === 'EDITOR'
      ? '#BAE6FD'
      : '#EDE9FE';

  const cornerFill =
    normalizedRole === 'ROOT_ADMIN'
      ? '#C4B5FD'
      : normalizedRole === 'ADMIN'
      ? '#FBCFE8'
      : '#D9F99D';

  const fontSize = Math.max(12, Math.round(size * 0.45));
  const dotSize = Math.max(7, Math.round(size * 0.26));

  return (
    <span
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '2px',
        border: '2px solid #1E293B',
        background: '#FFFFFF',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'visible',
        boxSizing: 'border-box',
      }}
    >
      {/* Crisp Geometric Bento Background Pattern */}
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 32 32"
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          pointerEvents: 'none',
        }}
      >
        <rect x="0" y="0" width="32" height="32" fill={primaryFill} />
        {/* Architectural bottom-left diagonal triangle block */}
        <polygon points="0,32 0,14 18,32" fill={cornerFill} />
        {/* Subtle graph-paper hairline grid */}
        <line x1="16" y1="0" x2="16" y2="32" stroke="#1E293B" strokeOpacity="0.14" strokeWidth="1" />
        <line x1="0" y1="16" x2="32" y2="16" stroke="#1E293B" strokeOpacity="0.14" strokeWidth="1" />
        {/* Crisp top-left corner registration bracket */}
        <polyline
          points="3,8 3,3 8,3"
          fill="none"
          stroke="#1E293B"
          strokeWidth="1.8"
          strokeLinecap="square"
        />
      </svg>

      {/* Bold Geometric Monogram Initial */}
      <span
        className="font-display"
        style={{
          position: 'relative',
          zIndex: 1,
          fontSize: `${fontSize}px`,
          fontWeight: 700,
          lineHeight: 1,
          color: '#1E293B',
          letterSpacing: '-0.02em',
          userSelect: 'none',
        }}
      >
        {initial}
      </span>

      {/* Live Status Square Indicator */}
      {showStatusDot && (
        <span
          style={{
            position: 'absolute',
            top: '-4px',
            right: '-4px',
            width: `${dotSize}px`,
            height: `${dotSize}px`,
            borderRadius: '2px',
            background: isApproved ? '#A7F3D0' : '#FDE68A',
            border: '1.5px solid #1E293B',
            zIndex: 2,
          }}
        />
      )}
    </span>
  );
};
