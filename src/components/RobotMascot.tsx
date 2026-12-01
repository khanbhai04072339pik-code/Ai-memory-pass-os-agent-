import React from 'react';

interface RobotMascotProps {
  variant?: 'hero' | 'md' | 'avatar';
  className?: string;
}

export const RobotMascot: React.FC<RobotMascotProps> = ({
  variant = 'avatar',
  className = '',
}) => {
  if (variant === 'avatar') {
    return (
      <div
        className={`relative flex items-center justify-center rounded-full bg-gradient-to-br from-blue-600/25 via-cyan-500/20 to-violet-600/25 border border-cyan-400/40 shadow-[0_0_14px_rgba(6,182,212,0.25)] ${className}`}
      >
        <svg
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
          className="w-5 h-5"
        >
          <path
            d="M20 5V9"
            stroke="#22D3EE"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="20" cy="4.5" r="2" fill="#38BDF8" />
          <rect
            x="7"
            y="10"
            width="26"
            height="21"
            rx="8"
            fill="#0F172A"
            stroke="#38BDF8"
            strokeWidth="2"
          />
          <rect x="11.5" y="14.5" width="17" height="10" rx="4.5" fill="#050816" />
          <circle cx="16" cy="19.5" r="2" fill="#22D3EE" />
          <circle cx="24" cy="19.5" r="2" fill="#22D3EE" />
          <path
            d="M17.5 22.8C18.3 23.6 21.7 23.6 22.5 22.8"
            stroke="#60A5FA"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <rect x="4" y="17" width="2.5" height="7" rx="1.25" fill="#6366F1" />
          <rect x="33.5" y="17" width="2.5" height="7" rx="1.25" fill="#6366F1" />
        </svg>
      </div>
    );
  }

  const dims = variant === 'hero' ? 'w-24 h-24 sm:w-28 sm:h-28' : 'w-14 h-14';

  return (
    <div className={`relative inline-flex items-center justify-center select-none ${className}`}>
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-gradient-to-tr from-blue-500/30 via-cyan-400/25 to-violet-500/30 blur-2xl scale-125 pointer-events-none"
      />
      <div
        className={`relative ${dims} rounded-3xl bg-gradient-to-b from-[#131d3d] to-[#080d1e] border border-cyan-400/35 shadow-[0_12px_36px_rgba(6,182,212,0.22)] flex items-center justify-center p-2`}
      >
        <svg
          viewBox="0 0 96 96"
          fill="none"
          aria-hidden="true"
          className="w-full h-full"
        >
          <defs>
            <linearGradient id="ampRobotShell" x1="16" y1="18" x2="80" y2="82" gradientUnits="userSpaceOnUse">
              <stop stopColor="#E2E8F0" />
              <stop offset="0.5" stopColor="#CBD5E1" />
              <stop offset="1" stopColor="#94A3B8" />
            </linearGradient>
            <linearGradient id="ampRobotAccent" x1="20" y1="24" x2="76" y2="76" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="0.55" stopColor="#3B82F6" />
              <stop offset="1" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>

          {/* Antenna */}
          <path d="M48 11V20" stroke="#38BDF8" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="48" cy="9" r="4.5" fill="#22D3EE" />
          <circle cx="48" cy="9" r="7.5" stroke="#22D3EE" strokeOpacity="0.35" strokeWidth="1.5" />

          {/* Ear Modules */}
          <rect x="9" y="34" width="7" height="18" rx="3.5" fill="url(#ampRobotAccent)" />
          <rect x="80" y="34" width="7" height="18" rx="3.5" fill="url(#ampRobotAccent)" />

          {/* Head Shell */}
          <rect
            x="16"
            y="20"
            width="64"
            height="46"
            rx="20"
            fill="url(#ampRobotShell)"
            stroke="url(#ampRobotAccent)"
            strokeWidth="2.5"
          />

          {/* Visor Screen */}
          <rect
            x="23"
            y="28"
            width="50"
            height="28"
            rx="13"
            fill="#050918"
            stroke="#38BDF8"
            strokeOpacity="0.45"
            strokeWidth="1.5"
          />

          {/* Glowing Friendly Eyes */}
          <ellipse cx="37" cy="40.5" rx="4.2" ry="5" fill="#22D3EE" />
          <ellipse cx="59" cy="40.5" rx="4.2" ry="5" fill="#22D3EE" />
          <circle cx="38.2" cy="39" r="1.4" fill="#ECFEFF" />
          <circle cx="60.2" cy="39" r="1.4" fill="#ECFEFF" />

          {/* Friendly Smile */}
          <path
            d="M42 48.5C44.2 51.2 51.8 51.2 54 48.5"
            stroke="#38BDF8"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Chest / Shoulders Badge */}
          <path
            d="M27 72C27 67.5 31 65 36 65H60C65 65 69 67.5 69 72V82C69 84.5 67 86 64 86H32C29 86 27 84.5 27 82V72Z"
            fill="#0F172A"
            stroke="url(#ampRobotAccent)"
            strokeWidth="2"
          />
          <circle cx="48" cy="76" r="4.5" fill="#22D3EE" fillOpacity="0.22" stroke="#22D3EE" strokeWidth="1.5" />
          <circle cx="48" cy="76" r="1.8" fill="#38BDF8" />
        </svg>
      </div>
    </div>
  );
};
