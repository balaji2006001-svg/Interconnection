export function Logo({ size = 'md', showTagline = false }: { size?: 'sm' | 'md' | 'lg'; showTagline?: boolean }) {
  const iconSize = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-12 h-12' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`${iconSize} rounded-xl bg-[#2B2B2B] p-1 shadow-md shadow-black/20 ring-1 ring-white/10 flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 120 120" fill="none" className="w-full h-full">
          <g stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" strokeOpacity="0.92">
            <line x1="29" y1="34" x2="88" y2="27" />
            <line x1="29" y1="34" x2="58" y2="61" />
            <line x1="88" y1="27" x2="58" y2="61" />
            <line x1="58" y1="61" x2="27" y2="90" />
            <line x1="58" y1="61" x2="92" y2="88" />
            <line x1="29" y1="34" x2="27" y2="90" />
            <line x1="88" y1="27" x2="92" y2="88" />
            <line x1="27" y1="90" x2="92" y2="88" />
          </g>
          <g>
            <circle cx="29" cy="34" r="9.5" fill="#1F7A7A" stroke="#2FA4A4" strokeWidth="2" />
            <circle cx="88" cy="27" r="9.5" fill="#1F7A7A" stroke="#2FA4A4" strokeWidth="2" />
            <circle cx="58" cy="61" r="10.5" fill="#1F7A7A" stroke="#2FA4A4" strokeWidth="2" />
            <circle cx="27" cy="90" r="9.5" fill="#1F7A7A" stroke="#2FA4A4" strokeWidth="2" />
            <circle cx="92" cy="88" r="9.5" fill="#1F7A7A" stroke="#2FA4A4" strokeWidth="2" />
          </g>
        </svg>
      </div>
      <div className="leading-tight">
        <span
          className={`${textSize} font-extrabold tracking-tight text-slate-900 dark:text-white`}
        >
          Meshly
        </span>
        {showTagline && (
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Bring what matters together.
          </p>
        )}
      </div>
    </div>
  );
}
