import { useEffect, useState } from 'react';
import { assetUrl } from '../config/env';
import { getInitials } from '../utils/format';

interface AvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-xs',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-2 h-2 border',
  sm: 'w-2.5 h-2.5 border-2',
  md: 'w-3 h-3 border-2',
  lg: 'w-4 h-4 border-2',
  xl: 'w-5 h-5 border-2',
};

export function Avatar({ name, src, size = 'md', isOnline, className = '' }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImage = Boolean(src) && !imgFailed;

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {showImage && src ? (
        <img
          src={assetUrl(src)}
          alt={name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={`${SIZE_CLASSES[size]} rounded-full object-cover ring-2 ring-slate-200/80 dark:ring-slate-800 bg-slate-200 dark:bg-slate-800`}
        />
      ) : (
        <div
          className={`${SIZE_CLASSES[size]} rounded-full bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center ring-2 ring-indigo-500/20 shadow-sm`}
          aria-label={name}
        >
          {getInitials(name)}
        </div>
      )}
      {typeof isOnline === 'boolean' && (
        <span
          title={isOnline ? 'Online' : 'Offline'}
          className={`absolute bottom-0 right-0 rounded-full border-white dark:border-slate-900 ${DOT_CLASSES[size]} ${
            isOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
          }`}
        />
      )}
    </div>
  );
}
