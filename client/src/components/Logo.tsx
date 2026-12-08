export function Logo({ size = 'md', showTagline = false }: { size?: 'sm' | 'md' | 'lg'; showTagline?: boolean }) {
  const iconSize = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-12 h-12' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <div className="flex items-center gap-2.5 select-none">
      <div
        className={`${iconSize} rounded-xl bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 p-1.5 shadow-md shadow-indigo-500/20 flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 32 32" fill="none" className="w-full h-full text-white">
          <circle cx="8" cy="16" r="3.2" fill="currentColor" />
          <circle cx="24" cy="9" r="3.2" fill="currentColor" />
          <circle cx="24" cy="23" r="3.2" fill="currentColor" />
          <path
            d="M10.8 14.6L21.2 10.2M10.8 17.4L21.2 21.8M24 12.2V19.8"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="leading-tight">
        <span
          className={`${textSize} font-extrabold tracking-tight bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 dark:from-blue-400 dark:via-indigo-400 dark:to-violet-400 bg-clip-text text-transparent`}
        >
          INTERCONNECTION
        </span>
        {showTagline && (
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Connect Locally. Share Freely.
          </p>
        )}
      </div>
    </div>
  );
}
