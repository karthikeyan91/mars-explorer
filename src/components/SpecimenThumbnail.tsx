import React from 'react';
import { CollectibleCategory } from '../game/types';

interface SpecimenThumbnailProps {
  category: CollectibleCategory;
  size?: number;
}

export const CATEGORY_LABELS: Record<CollectibleCategory, string> = {
  rock: 'Mars Rock',
  mineral: 'Mineral',
  crystal: 'Crystal',
  meteorite: 'Meteorite',
  soil: 'Mars Soil',
  unusual: 'Mystery Find',
  bio: 'Bio Clue',
};

export const SpecimenThumbnail: React.FC<SpecimenThumbnailProps> = ({ category, size = 56 }) => {
  const id = `grad-${category}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="shrink-0 select-none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${id}-bg`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#1e293b" />
          <stop offset="100%" stopColor="#090e17" />
        </radialGradient>
        <linearGradient id={`${id}-rock`} x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#f97316" />
          <stop offset="55%" stopColor="#c2410c" />
          <stop offset="100%" stopColor="#7c2d12" />
        </linearGradient>
        <linearGradient id={`${id}-crystal`} x1="20%" y1="10%" x2="80%" y2="90%">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="45%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0369a1" />
        </linearGradient>
        <linearGradient id={`${id}-mineral`} x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="50%" stopColor="#2563eb" />
          <stop offset="100%" stopColor="#1e3a8a" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#e2e8f0" />
          <stop offset="50%" stopColor="#64748b" />
          <stop offset="100%" stopColor="#334155" />
        </linearGradient>
        <linearGradient id={`${id}-soil`} x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="55%" stopColor="#d97706" />
          <stop offset="100%" stopColor="#78350f" />
        </linearGradient>
        <linearGradient id={`${id}-unusual`} x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stopColor="#f3e8ff" />
          <stop offset="50%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#6b21a8" />
        </linearGradient>
        <radialGradient id={`${id}-bio`} cx="36%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#99f6e4" />
          <stop offset="55%" stopColor="#14b8a6" />
          <stop offset="100%" stopColor="#0f766e" />
        </radialGradient>
      </defs>

      <rect x="2" y="2" width="60" height="60" rx="12" fill={`url(#${id}-bg)`} stroke="rgba(148,163,184,0.22)" strokeWidth="1.5" />
      <ellipse cx="32" cy="51" rx="18" ry="4" fill="rgba(0,0,0,0.45)" />

      {category === 'rock' && (
        <g>
          <polygon points="18,42 14,27 25,15 44,17 50,32 42,46 25,47" fill={`url(#${id}-rock)`} stroke="#fb923c" strokeWidth="1.2" />
          <polyline points="25,15 31,29 50,32" fill="none" stroke="rgba(255,237,213,0.45)" strokeWidth="1.2" />
          <line x1="31" y1="29" x2="25" y2="47" stroke="rgba(124,45,18,0.65)" strokeWidth="1.2" />
        </g>
      )}

      {category === 'crystal' && (
        <g>
          <polygon points="32,10 44,27 39,47 25,47 20,27" fill={`url(#${id}-crystal)`} stroke="#bae6fd" strokeWidth="1.2" />
          <polygon points="17,31 24,23 26,46 18,45" fill="#0284c7" stroke="#7dd3fc" strokeWidth="1" />
          <polygon points="46,32 39,24 38,46 46,45" fill="#0369a1" stroke="#7dd3fc" strokeWidth="1" />
          <line x1="32" y1="10" x2="32" y2="47" stroke="rgba(255,255,255,0.55)" strokeWidth="1.1" />
        </g>
      )}

      {category === 'mineral' && (
        <g>
          <polygon points="32,12 49,28 32,48 15,28" fill={`url(#${id}-mineral)`} stroke="#93c5fd" strokeWidth="1.3" />
          <polygon points="32,12 40,28 32,48 24,28" fill="rgba(255,255,255,0.2)" />
          <circle cx="27" cy="23" r="2.2" fill="#eff6ff" />
        </g>
      )}

      {category === 'meteorite' && (
        <g>
          <polygon points="17,36 16,22 30,14 47,20 49,38 35,47 20,45" fill={`url(#${id}-metal)`} stroke="#cbd5e1" strokeWidth="1.2" />
          <circle cx="27" cy="27" r="3.5" fill="#1e293b" stroke="#94a3b8" strokeWidth="0.8" />
          <circle cx="38" cy="35" r="2.8" fill="#1e293b" stroke="#94a3b8" strokeWidth="0.8" />
          <circle cx="36" cy="22" r="2" fill="#334155" />
        </g>
      )}

      {category === 'soil' && (
        <g>
          <ellipse cx="32" cy="41" rx="18" ry="8" fill="#92400e" />
          <path d="M14 41 Q24 19 32 21 Q42 19 50 41 Z" fill={`url(#${id}-soil)`} stroke="#fbbf24" strokeWidth="1.1" />
          <circle cx="26" cy="34" r="1.5" fill="#fef3c7" />
          <circle cx="36" cy="30" r="1.5" fill="#fef3c7" />
          <circle cx="40" cy="37" r="1.2" fill="#fde68a" />
        </g>
      )}

      {category === 'unusual' && (
        <g>
          <circle cx="32" cy="32" r="16" fill="none" stroke={`url(#${id}-unusual)`} strokeWidth="6" />
          <circle cx="32" cy="32" r="8" fill="#581c87" stroke="#e9d5ff" strokeWidth="1.5" />
          <circle cx="32" cy="32" r="3.2" fill="#faf5ff" />
        </g>
      )}

      {category === 'bio' && (
        <g>
          <circle cx="32" cy="32" r="16" fill={`url(#${id}-bio)`} stroke="#99f6e4" strokeWidth="1.5" />
          <ellipse cx="27" cy="28" rx="4.5" ry="2.8" fill="rgba(255,255,255,0.45)" transform="rotate(-25 27 28)" />
          <circle cx="36" cy="35" r="3.2" fill="#ccfbf1" />
          <circle cx="26" cy="36" r="2" fill="#99f6e4" />
        </g>
      )}
    </svg>
  );
};
