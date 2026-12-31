import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Multi-layered traffic-engineering CAD icons inspired by Synchro, AnyLogic, and SUMO.
 * Uses asphalt fills, crisp white/amber markings, signal optics, and SADC/MUTCD sign shapes.
 */

export const SelectCadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path
      d="M5.5 3.5L18.5 11.2L12.7 12.8L10.3 18.8L5.5 3.5Z"
      fill="#0f172a"
      stroke="#e2e8f0"
      strokeWidth={1.3}
      strokeLinejoin="round"
    />
    <path d="M13 13.5L17.5 18" stroke="#38bdf8" strokeWidth={1.8} strokeLinecap="round" />
  </svg>
);

export const PanCadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path
      d="M12 2.5L9.2 5.5H14.8L12 2.5ZM12 21.5L9.2 18.5H14.8L12 21.5ZM2.5 12L5.5 9.2V14.8L2.5 12ZM21.5 12L18.5 9.2V14.8L21.5 12Z"
      fill="#64748b"
    />
    <circle cx="12" cy="12" r="2.6" fill="#0284c7" stroke="#f8fafc" strokeWidth={1.1} />
  </svg>
);

export const RoadCadIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Green verges */}
    <path d="M2 20L7.5 4H16.5L22 20H2Z" fill="#86efac" opacity={0.45} />
    {/* Asphalt carriageway */}
    <path d="M4.8 20L9 4H15L19.2 20H4.8Z" fill="#334155" stroke="#1e293b" strokeWidth={0.8} strokeLinejoin="round" />
    {/* Edge lines */}
    <path d="M6.1 19.6L9.7 4.4" stroke="#f8fafc" strokeWidth={0.9} strokeLinecap="round" />
    <path d="M17.9 19.6L14.3 4.4" stroke="#f8fafc" strokeWidth={0.9} strokeLinecap="round" />
    {/* Amber dashed center line */}
    <path d="M12 5.5V8M12 10.2V13.2M12 15.6V19.2" stroke="#fbbf24" strokeWidth={1.35} strokeLinecap="round" />
  </svg>
);

export const IntersectionCadIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Cross asphalt deck with bell-mouth corners */}
    <path
      d="M8.5 2H15.5V6.5C15.5 7.6 16.4 8.5 17.5 8.5H22V15.5H17.5C16.4 15.5 15.5 16.4 15.5 17.5V22H8.5V17.5C8.5 16.4 7.6 15.5 6.5 15.5H2V8.5H6.5C7.6 8.5 8.5 7.6 8.5 6.5V2Z"
      fill="#334155"
      stroke="#1e293b"
      strokeWidth={0.8}
    />
    {/* Crosswalk stripes */}
    <path d="M9.6 6.8H14.4M9.6 17.2H14.4M6.8 9.6V14.4M17.2 9.6V14.4" stroke="#e2e8f0" strokeWidth={1.1} strokeDasharray="1.1 1" />
    {/* Miniature 3-lens signal head in center */}
    <rect x="10.2" y="8.2" width="3.6" height="7.6" rx="1.1" fill="#0f172a" stroke="#94a3b8" strokeWidth={0.5} />
    <circle cx="12" cy="9.9" r="0.85" fill="#ef4444" />
    <circle cx="12" cy="12" r="0.85" fill="#f59e0b" />
    <circle cx="12" cy="14.1" r="0.85" fill="#22c55e" />
  </svg>
);

export const AuxiliaryCadIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Sidewalk + road strip */}
    <rect x="2" y="14" width="20" height="7" rx="1.2" fill="#334155" />
    <path d="M4 17.5H20" stroke="#fbbf24" strokeWidth={0.9} strokeDasharray="2 2" />
    {/* Tapered recessed bus bay */}
    <path d="M4 14.2L6.5 10.6H17.5L20 14.2" fill="#475569" stroke="#f8fafc" strokeWidth={0.7} />
    {/* Transit bus glyph */}
    <rect x="6.5" y="4.8" width="11" height="7.2" rx="1.6" fill="#0284c7" stroke="#0f172a" strokeWidth={0.7} />
    <rect x="7.8" y="6.2" width="3.8" height="2.6" rx="0.4" fill="#bae6fd" />
    <rect x="12.4" y="6.2" width="3.8" height="2.6" rx="0.4" fill="#bae6fd" />
    <circle cx="8.8" cy="12.2" r="1.2" fill="#1e293b" stroke="#f8fafc" strokeWidth={0.5} />
    <circle cx="15.2" cy="12.2" r="1.2" fill="#1e293b" stroke="#f8fafc" strokeWidth={0.5} />
    {/* Stop beacon */}
    <circle cx="19.5" cy="6.2" r="1.6" fill="#f59e0b" stroke="#0f172a" strokeWidth={0.5} />
  </svg>
);

export const MiscCadIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Office building */}
    <rect x="3" y="5" width="9.5" height="14.5" rx="0.9" fill="#475569" stroke="#1e293b" strokeWidth={0.7} />
    <rect x="4.8" y="7" width="2" height="2" rx="0.3" fill="#bae6fd" />
    <rect x="8.2" y="7" width="2" height="2" rx="0.3" fill="#bae6fd" />
    <rect x="4.8" y="10.5" width="2" height="2" rx="0.3" fill="#fef08a" />
    <rect x="8.2" y="10.5" width="2" height="2" rx="0.3" fill="#bae6fd" />
    <rect x="6.5" y="15.5" width="2.4" height="4" fill="#1e293b" />
    {/* House */}
    <path d="M12.5 14L17 10L21.5 14V19.5H12.5V14Z" fill="#e2e8f0" stroke="#334155" strokeWidth={0.7} strokeLinejoin="round" />
    <path d="M11.7 14.3L17 9.6L22.3 14.3" stroke="#b91c1c" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    {/* Tree */}
    <circle cx="18.2" cy="6.3" r="3.2" fill="#16a34a" stroke="#14532d" strokeWidth={0.6} />
    <path d="M16.8 5.2A1.8 1.8 0 0 1 18.8 4.4" stroke="#86efac" strokeWidth={0.9} strokeLinecap="round" />
  </svg>
);

export const DemandCadIcon: React.FC<IconProps> = ({ className = 'h-5 w-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Origin node */}
    <circle cx="4.5" cy="12" r="2.2" fill="#0f172a" stroke="#f8fafc" strokeWidth={0.8} />
    {/* Flowing OD movement arrows */}
    <path d="M6.8 12H11C13.5 12 14.5 6.5 18 6.5H19.5" stroke="#0284c7" strokeWidth={2.0} strokeLinecap="round" />
    <path d="M17.2 4.3L20.3 6.5L17.2 8.7" fill="#0284c7" />
    <path d="M6.8 12H19.5" stroke="#16a34a" strokeWidth={2.2} strokeLinecap="round" />
    <path d="M17.3 9.9L20.6 12L17.3 14.1" fill="#16a34a" />
    <path d="M6.8 12H11C13.5 12 14.5 17.5 18 17.5H19.5" stroke="#f59e0b" strokeWidth={1.9} strokeLinecap="round" />
    <path d="M17.2 15.3L20.3 17.5L17.2 19.7" fill="#f59e0b" />
  </svg>
);

// --- Road & Intersection Sub-tool Icons ---

export const SpliceRoadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path d="M3 18C7.5 18 8.5 6 14 6C17.5 6 18.5 10.5 21 10.5" stroke="#334155" strokeWidth={4.2} strokeLinecap="round" />
    <path d="M3 18C7.5 18 8.5 6 14 6C17.5 6 18.5 10.5 21 10.5" stroke="#fbbf24" strokeWidth={0.9} strokeDasharray="2 2" strokeLinecap="round" />
    <circle cx="8" cy="12" r="2.2" fill="#0284c7" stroke="#ffffff" strokeWidth={1} />
    <circle cx="15" cy="6.2" r="2.2" fill="#0284c7" stroke="#ffffff" strokeWidth={1} />
  </svg>
);

export const MedianRoadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <rect x="2.5" y="4" width="6.5" height="16" rx="1" fill="#334155" />
    <rect x="15" y="4" width="6.5" height="16" rx="1" fill="#334155" />
    <path d="M5.75 6V9M5.75 11.5V14.5M5.75 17V19" stroke="#f8fafc" strokeWidth={0.85} />
    <path d="M18.25 6V9M18.25 11.5V14.5M18.25 17V19" stroke="#f8fafc" strokeWidth={0.85} />
    <rect x="9.7" y="4.5" width="4.6" height="15" rx="2" fill="#22c55e" stroke="#15803d" strokeWidth={0.9} />
    <circle cx="12" cy="8.5" r="1.2" fill="#166534" />
    <circle cx="12" cy="15.5" r="1.2" fill="#166534" />
  </svg>
);

export const SlipLaneIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path d="M4 20V3H10V20H4Z" fill="#334155" />
    <path d="M4 13H21V19H4V13Z" fill="#334155" />
    <path d="M10 7.5C14.8 7.5 17.5 10.2 19.5 13.5" stroke="#0284c7" strokeWidth={2.5} strokeLinecap="round" />
    <path d="M17.2 13.2L20.3 14.2L19.9 10.9" fill="#0284c7" />
    {/* Triangular channelized island */}
    <path d="M10.5 12.2H15.2C14.2 10 12.5 8.8 10.5 8.6V12.2Z" fill="#4ade80" stroke="#15803d" strokeWidth={0.7} />
  </svg>
);

export const CrossSectionIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Curb & sidewalks */}
    <rect x="2" y="13" width="3.5" height="3" fill="#cbd5e1" stroke="#64748b" strokeWidth={0.5} />
    <rect x="18.5" y="13" width="3.5" height="3" fill="#cbd5e1" stroke="#64748b" strokeWidth={0.5} />
    {/* Asphalt carriageway */}
    <rect x="5.5" y="13.5" width="13" height="2.5" fill="#334155" />
    {/* Median crown */}
    <rect x="11" y="12" width="2" height="4" rx="0.5" fill="#22c55e" />
    {/* Dimension arrow above */}
    <path d="M3 7H21M3 5V9M21 5V9" stroke="#0284c7" strokeWidth={1.4} strokeLinecap="round" />
    <path d="M5.5 5.4L3 7L5.5 8.6M18.5 5.4L21 7L18.5 8.6" stroke="#0284c7" strokeWidth={1.1} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const IslandIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <rect x="2" y="3" width="20" height="18" rx="2" fill="#334155" />
    <path d="M5.5 17L10 6.5C10.5 5.3 13.5 5.3 14 6.5L18.5 17C19 18.2 18 19 16.5 19H7.5C6 19 5 18.2 5.5 17Z" fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.8} />
    <path d="M7.8 16.5L11.2 8.2C11.5 7.6 12.5 7.6 12.8 8.2L16.2 16.5H7.8Z" fill="#22c55e" />
  </svg>
);

export const BridgeIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Lower road */}
    <rect x="9" y="2.5" width="6" height="19" fill="#64748b" opacity={0.75} />
    <path d="M12 4V20" stroke="#f8fafc" strokeWidth={0.7} strokeDasharray="1.8 1.8" />
    {/* Shadow under overpass */}
    <rect x="2" y="12.2" width="20" height="3.2" fill="#0f172a" opacity={0.35} />
    {/* Upper bridge deck */}
    <rect x="2" y="8" width="20" height="6.2" rx="0.8" fill="#334155" stroke="#e2e8f0" strokeWidth={0.8} />
    <path d="M4 11.1H20" stroke="#fbbf24" strokeWidth={1.1} strokeDasharray="2.2 1.8" />
  </svg>
);

export const SignalMastIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path d="M5 20V5H19" stroke="#475569" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    <rect x="3" y="19" width="4" height="2" rx="0.5" fill="#1e293b" />
    <rect x="13.5" y="5.8" width="4.4" height="10" rx="1.2" fill="#0f172a" stroke="#64748b" strokeWidth={0.6} />
    <circle cx="15.7" cy="8.1" r="1.05" fill="#ef4444" />
    <circle cx="15.7" cy="10.8" r="1.05" fill="#f59e0b" />
    <circle cx="15.7" cy="13.5" r="1.05" fill="#22c55e" />
  </svg>
);

export const SignalHeadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <rect x="7.5" y="2.5" width="9" height="19" rx="3" fill="#0f172a" stroke="#64748b" strokeWidth={0.9} />
    <circle cx="12" cy="6.8" r="2.1" fill="#ef4444" />
    <circle cx="12" cy="12" r="2.1" fill="#f59e0b" />
    <circle cx="12" cy="17.2" r="2.1" fill="#22c55e" />
  </svg>
);

export const PrioritiesIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    {/* Octagonal Stop + Yield badge */}
    <polygon points="6.5,3 11.5,3 14.5,6 14.5,11 11.5,14 6.5,14 3.5,11 3.5,6" fill="#dc2626" stroke="#f8fafc" strokeWidth={0.8} />
    <rect x="6" y="7.9" width="6" height="1.3" rx="0.4" fill="#f8fafc" />
    <path d="M11.5 11.5H21.5L16.5 20.5L11.5 11.5Z" fill="#f8fafc" stroke="#dc2626" strokeWidth={1.6} strokeLinejoin="round" />
  </svg>
);

export const AutoIslandsIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <rect x="2.5" y="2.5" width="19" height="19" rx="2" fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.8} />
    <path d="M9 2.5H15V21.5H9V2.5Z" fill="#475569" />
    <path d="M2.5 9H21.5V15H2.5V9Z" fill="#475569" />
    <polygon points="4.2,4.2 8.2,4.2 4.2,8.2" fill="#22c55e" />
    <polygon points="19.8,4.2 15.8,4.2 19.8,8.2" fill="#22c55e" />
    <polygon points="4.2,19.8 8.2,19.8 4.2,15.8" fill="#22c55e" />
    <polygon points="19.8,19.8 15.8,19.8 19.8,15.8" fill="#22c55e" />
  </svg>
);

export const RiverCadIcon: React.FC<IconProps> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none">
    <path d="M3 16C7 10 12 20 21 8" stroke="#0284c7" strokeWidth={5.2} strokeLinecap="round" />
    <path d="M3 16C7 10 12 20 21 8" stroke="#bae6fd" strokeWidth={1.2} strokeDasharray="2 3" strokeLinecap="round" />
  </svg>
);

/** Crisp domain-authentic engineering icons for every Auxiliary asset item */
export const renderAuxiliaryIcon = (type: string): React.ReactNode => {
  const cls = 'h-4 w-4 shrink-0';
  switch (type) {
    case 'bus_stop':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="2" y="13" width="20" height="7" rx="1" fill="#334155" />
          <path d="M4 13L7 8.5H17L20 13" fill="#0284c7" fillOpacity={0.25} stroke="#0284c7" strokeWidth={1.4} />
          <path d="M7.5 11H16.5" stroke="#fbbf24" strokeWidth={1.5} strokeDasharray="2 1.5" />
          <rect x="8.5" y="4" width="7" height="4.5" rx="1" fill="#0284c7" />
        </svg>
      );
    case 'bus_shelter':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M3 8.5L12 5L21 8.5H3Z" fill="#0284c7" stroke="#0369a1" strokeWidth={0.8} />
          <rect x="5" y="8.5" width="14" height="9.5" fill="#e0f2fe" stroke="#64748b" strokeWidth={1} />
          <path d="M8 14.5H16" stroke="#b45309" strokeWidth={1.8} strokeLinecap="round" />
          <path d="M5 18.5H19" stroke="#334155" strokeWidth={1.5} />
        </svg>
      );
    case 'sign_bus_stop':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 13V21" stroke="#475569" strokeWidth={1.8} />
          <rect x="5.5" y="3.5" width="13" height="10" rx="1.6" fill="#0284c7" stroke="#0f172a" strokeWidth={0.8} />
          <rect x="8.5" y="5.5" width="7" height="5" rx="1" fill="#f8fafc" />
          <circle cx="9.8" cy="11.3" r="0.9" fill="#fbbf24" />
          <circle cx="14.2" cy="11.3" r="0.9" fill="#fbbf24" />
        </svg>
      );
    case 'parking_bay':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="3" y="3" width="18" height="18" rx="3" fill="#1d4ed8" />
          <text x="12" y="16.5" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="700" fontFamily="sans-serif">P</text>
        </svg>
      );
    case 'wheelchair_ramp':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <polygon points="3,19 21,19 21,10" fill="#cbd5e1" stroke="#475569" strokeWidth={1} />
          <path d="M3 19L21 10" stroke="#f59e0b" strokeWidth={2.2} />
          <circle cx="10.5" cy="9" r="1.4" fill="#0284c7" />
          <path d="M10.5 11.5V14.5H13.5" stroke="#0284c7" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'fence':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M4 18V7L6 5L8 7V18M10 18V7L12 5L14 7V18M16 18V7L18 5L20 7V18" fill="#cbd5e1" stroke="#475569" strokeWidth={1} />
          <path d="M3 10.5H21M3 15.5H21" stroke="#64748b" strokeWidth={1.5} />
        </svg>
      );
    case 'guardrail':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M5 10V19M12 10V19M19 10V19" stroke="#334155" strokeWidth={2} />
          <rect x="2" y="7" width="20" height="4.8" rx="0.8" fill="#94a3b8" stroke="#334155" strokeWidth={0.9} />
          <path d="M2 9.4H22" stroke="#f8fafc" strokeWidth={0.9} />
        </svg>
      );
    case 'sign_stop':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <polygon points="7.5,2.5 16.5,2.5 21.5,7.5 21.5,16.5 16.5,21.5 7.5,21.5 2.5,16.5 2.5,7.5" fill="#dc2626" stroke="#f8fafc" strokeWidth={1.1} />
          <text x="12" y="14" textAnchor="middle" fill="#ffffff" fontSize="6.4" fontWeight="800" fontFamily="sans-serif">STOP</text>
        </svg>
      );
    case 'sign_yield':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M3 4.5H21L12 20.5L3 4.5Z" fill="#f8fafc" stroke="#dc2626" strokeWidth={2.6} strokeLinejoin="round" />
        </svg>
      );
    case 'sign_speed':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <circle cx="12" cy="12" r="9.2" fill="#f8fafc" stroke="#dc2626" strokeWidth={2.4} />
          <text x="12" y="14.7" textAnchor="middle" fill="#0f172a" fontSize="7.6" fontWeight="800" fontFamily="sans-serif">60</text>
        </svg>
      );
    case 'sign_hospital':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="3" y="3" width="18" height="18" rx="2.5" fill="#0369a1" />
          <text x="12" y="16.5" textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="800" fontFamily="sans-serif">H</text>
        </svg>
      );
    case 'sign_school':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 3.2L21.2 19.5H2.8L12 3.2Z" fill="#fef08a" stroke="#dc2626" strokeWidth={2} strokeLinejoin="round" />
          <circle cx="12" cy="11.2" r="1.4" fill="#0f172a" />
          <path d="M10.2 16.2L12 13L13.8 16.2" stroke="#0f172a" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'sign_ped_crossing':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 3.2L21.2 19.5H2.8L12 3.2Z" fill="#f8fafc" stroke="#dc2626" strokeWidth={2} strokeLinejoin="round" />
          <path d="M8 17H16" stroke="#0f172a" strokeWidth={1.3} strokeDasharray="1.6 1.2" />
          <circle cx="12" cy="10.2" r="1.3" fill="#0f172a" />
          <path d="M12 11.8L10.4 15.2M12 11.8L13.8 14.9" stroke="#0f172a" strokeWidth={1.4} strokeLinecap="round" />
        </svg>
      );
    case 'sign_warning':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 3.2L21.2 19.5H2.8L12 3.2Z" fill="#facc15" stroke="#0f172a" strokeWidth={1.4} strokeLinejoin="round" />
          <path d="M12 9.2V14" stroke="#0f172a" strokeWidth={2.2} strokeLinecap="round" />
          <circle cx="12" cy="16.8" r="1.2" fill="#0f172a" />
        </svg>
      );
    case 'light_solar':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 21V9" stroke="#475569" strokeWidth={1.8} />
          <rect x="6" y="4" width="9" height="4.5" rx="0.5" transform="rotate(-12 6 4)" fill="#1d4ed8" stroke="#0f172a" strokeWidth={0.7} />
          <path d="M12 10H18" stroke="#475569" strokeWidth={1.6} />
          <circle cx="18.5" cy="10.5" r="2.2" fill="#fde047" stroke="#eab308" strokeWidth={0.6} />
        </svg>
      );
    case 'light_cobra':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M6 21V9C6 6.2 8.2 5 11.5 5H17" stroke="#475569" strokeWidth={2} strokeLinecap="round" />
          <ellipse cx="17.8" cy="5.8" rx="3" ry="1.4" fill="#fde047" stroke="#64748b" strokeWidth={0.8} />
          <path d="M15 8L13.5 14M17.8 8V14M20.5 8L21.5 14" stroke="#facc15" strokeWidth={0.9} opacity={0.75} />
        </svg>
      );
    case 'light_double':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 21V6M5 7H19" stroke="#475569" strokeWidth={1.9} strokeLinecap="round" />
          <circle cx="5" cy="8.2" r="2" fill="#fde047" stroke="#ca8a04" strokeWidth={0.6} />
          <circle cx="19" cy="8.2" r="2" fill="#fde047" stroke="#ca8a04" strokeWidth={0.6} />
        </svg>
      );
    case 'light_pedestrian':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <path d="M12 21V9" stroke="#475569" strokeWidth={1.9} />
          <circle cx="12" cy="7" r="3.4" fill="#fef08a" stroke="#eab308" strokeWidth={1} />
          <path d="M9.5 21H14.5" stroke="#334155" strokeWidth={1.8} strokeLinecap="round" />
        </svg>
      );
    case 'drain':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="4" y="6" width="16" height="12" rx="1.5" fill="#475569" stroke="#1e293b" strokeWidth={1} />
          <path d="M7.5 6V18M10.5 6V18M13.5 6V18M16.5 6V18" stroke="#0f172a" strokeWidth={1.3} />
        </svg>
      );
    case 'bench':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="3" y="7" width="18" height="4.5" rx="0.8" fill="#b45309" stroke="#78350f" strokeWidth={0.7} />
          <rect x="3" y="13" width="18" height="2.6" rx="0.6" fill="#d97706" stroke="#78350f" strokeWidth={0.7} />
          <path d="M5.5 15.6V19.5M18.5 15.6V19.5" stroke="#334155" strokeWidth={1.8} strokeLinecap="round" />
        </svg>
      );
    case 'bollard':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <rect x="8.8" y="4" width="6.4" height="16" rx="2.6" fill="#334155" stroke="#0f172a" strokeWidth={0.8} />
          <rect x="8.8" y="7.5" width="6.4" height="2.4" fill="#facc15" />
          <rect x="6" y="19" width="12" height="2.2" rx="0.8" fill="#64748b" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none">
          <circle cx="12" cy="12" r="7" fill="#0284c7" />
        </svg>
      );
  }
};

/** Crisp top-down/architectural engineering icons for Misc & Buildings pallet */
export const renderMiscCadIcon = (type: string): React.ReactNode => {
  const cls = 'h-4 w-4 shrink-0';
  if (type.startsWith('house_')) {
    const roof = type === 'house_small' ? '#b91c1c' : type === 'house_med' ? '#b45309' : '#0f766e';
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <path d="M4.5 11.5L12 5L19.5 11.5V19.5H4.5V11.5Z" fill="#e2e8f0" stroke="#334155" strokeWidth={0.9} />
        <path d="M3 12L12 4.2L21 12" stroke={roof} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        <rect x="10.2" y="14" width="3.6" height="5.5" fill="#475569" />
      </svg>
    );
  }
  if (type.startsWith('warehouse_')) {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <path d="M3 9.5L12 5.5L21 9.5V19.5H3V9.5Z" fill="#cbd5e1" stroke="#334155" strokeWidth={0.9} />
        <rect x="6" y="12.5" width="5" height="7" fill="#475569" />
        <rect x="13" y="12.5" width="5" height="7" fill="#475569" />
        <path d="M6 15H11M13 15H18" stroke="#94a3b8" strokeWidth={0.8} />
      </svg>
    );
  }
  if (type === 'filling_station') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <rect x="3" y="5" width="18" height="4.5" rx="0.8" fill="#dc2626" stroke="#991b1b" strokeWidth={0.7} />
        <rect x="3" y="9.5" width="18" height="1.6" fill="#facc15" />
        <path d="M6 11V19M18 11V19" stroke="#475569" strokeWidth={1.8} />
        <rect x="9.5" y="13.5" width="5" height="5.5" rx="0.6" fill="#e2e8f0" stroke="#334155" strokeWidth={0.8} />
      </svg>
    );
  }
  if (type.startsWith('shop_') || type === 'supermarket') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <rect x="3.5" y="8.5" width="17" height="11" fill="#e2e8f0" stroke="#334155" strokeWidth={0.8} />
        <path d="M2.5 9L4.5 5H19.5L21.5 9H2.5Z" fill={type === 'supermarket' ? '#0284c7' : '#d97706'} />
        <rect x="6" y="12.5" width="5.5" height="4" fill="#bae6fd" stroke="#0369a1" strokeWidth={0.6} />
        <rect x="13.5" y="12.5" width="4" height="7" fill="#334155" />
      </svg>
    );
  }
  if (type === 'hospital' || type === 'clinic') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <rect x="4" y="4.5" width="16" height="15" rx="1.2" fill="#f8fafc" stroke="#475569" strokeWidth={0.9} />
        <path d="M12 7.8V16.2M7.8 12H16.2" stroke="#dc2626" strokeWidth={2.6} strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'school') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <path d="M12 4L20.5 9.5H3.5L12 4Z" fill="#0369a1" />
        <rect x="4.5" y="9.5" width="15" height="10" fill="#fef3c7" stroke="#b45309" strokeWidth={0.8} />
        <rect x="10.2" y="14" width="3.6" height="5.5" fill="#78350f" />
        <rect x="6.5" y="11.5" width="2.2" height="2" fill="#bae6fd" />
        <rect x="15.3" y="11.5" width="2.2" height="2" fill="#bae6fd" />
      </svg>
    );
  }
  if (type === 'billboard') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <rect x="2.5" y="4" width="19" height="10.5" rx="1" fill="#0f172a" stroke="#64748b" strokeWidth={0.9} />
        <rect x="4.5" y="6" width="15" height="6.5" rx="0.4" fill="#38bdf8" />
        <path d="M7.5 14.5V20M16.5 14.5V20" stroke="#475569" strokeWidth={2} />
      </svg>
    );
  }
  if (type === 'fence') return renderAuxiliaryIcon('fence');
  if (type === 'grass_patch') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <path d="M4 15.5C3.5 10.5 8 5.5 13 6.5C18 7.5 21 12 19.5 16C18 19.5 5 19.5 4 15.5Z" fill="#4ade80" stroke="#15803d" strokeWidth={1.1} />
      </svg>
    );
  }
  if (type === 'tree_pine') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <rect x="10.8" y="16" width="2.4" height="5" fill="#78350f" />
        <path d="M12 3L18.5 11.5H14.5L19.5 17H4.5L9.5 11.5H5.5L12 3Z" fill="#15803d" stroke="#14532d" strokeWidth={0.7} strokeLinejoin="round" />
      </svg>
    );
  }
  if (type === 'tree_palm') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        <path d="M12 20.5C12.5 16 12.2 12 11.5 9" stroke="#92400e" strokeWidth={2.2} strokeLinecap="round" />
        <path d="M11.5 9C8 6.5 5 7 3.5 9.5M11.5 9C15 6.5 18 7 20.5 9.5M11.5 9C8.5 10 6.5 11.8 5.5 14M11.5 9C14.5 10 16.5 11.8 17.5 14M11.5 9C11.5 5.8 12.8 4 15 3.5" stroke="#16a34a" strokeWidth={2} strokeLinecap="round" />
      </svg>
    );
  }
  if (type.startsWith('tree_') || type === 'bush') {
    return (
      <svg viewBox="0 0 24 24" className={cls} fill="none">
        {type !== 'bush' && <rect x="10.8" y="15.5" width="2.4" height="5.5" fill="#78350f" />}
        <circle cx="12" cy={type === 'bush' ? 14 : 10.5} r={type === 'bush' ? 5.5 : 6.2} fill="#16a34a" stroke="#14532d" strokeWidth={0.8} />
        <circle cx="9.6" cy={type === 'bush' ? 12 : 8.5} r="2.2" fill="#4ade80" opacity={0.65} />
      </svg>
    );
  }
  // Office / mid / tower buildings
  return (
    <svg viewBox="0 0 24 24" className={cls} fill="none">
      <rect
        x={type === 'building_tower' ? 7 : 5}
        y={type === 'building_tower' ? 2.5 : type === 'building_mid' ? 5.5 : 9.5}
        width={type === 'building_tower' ? 10 : 14}
        height={type === 'building_tower' ? 18.5 : type === 'building_mid' ? 15.5 : 11.5}
        rx="0.9"
        fill="#334155"
        stroke="#0f172a"
        strokeWidth={0.8}
      />
      <rect x={type === 'building_tower' ? 9.2 : 7.5} y={type === 'building_tower' ? 5.5 : 11.5} width="2.2" height="2" rx="0.3" fill="#bae6fd" />
      <rect x={type === 'building_tower' ? 12.8 : 14.2} y={type === 'building_tower' ? 5.5 : 11.5} width="2.2" height="2" rx="0.3" fill="#fef08a" />
      <rect x={type === 'building_tower' ? 9.2 : 7.5} y={type === 'building_tower' ? 9.5 : 15} width="2.2" height="2" rx="0.3" fill="#bae6fd" />
      <rect x={type === 'building_tower' ? 12.8 : 14.2} y={type === 'building_tower' ? 9.5 : 15} width="2.2" height="2" rx="0.3" fill="#bae6fd" />
    </svg>
  );
};
