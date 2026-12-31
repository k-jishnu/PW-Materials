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

  const fontSize = Math.max(12, Math.round(size * 0.48));
  const dotSize = Math.max(7, Math.round(size * 0.26));

  return (
    <span
      style={{
        position: 'relative',
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '2px',
        border: '2px solid #1E293B',
        background: primaryFill,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        overflow: 'visible',
        boxSizing: 'border-box',
      }}
    >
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
