import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { assetUrl } from '../config/env';
import { getAuthToken } from '../services/api';

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
}

export function ProtectedImage({ src, alt, className = '' }: ProtectedImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const isDirectPublicUrl = /^(https?:|blob:|data:)/i.test(src);

  useEffect(() => {
    setFailed(false);
    if (isDirectPublicUrl) {
      setObjectUrl(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    const loadMedia = async () => {
      try {
        const token = getAuthToken();
        const response = await fetch(assetUrl(src), {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!response.ok) {
          if (!cancelled) setFailed(true);
          return;
        }
        const blob = await response.blob();
        createdUrl = URL.createObjectURL(blob);
        if (!cancelled) {
          setObjectUrl(createdUrl);
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    void loadMedia();

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src, isDirectPublicUrl]);

  if (failed) {
    return (
      <div className="flex flex-col items-center justify-center gap-1.5 py-8 px-4 text-slate-400 dark:text-slate-500">
        <ImageOff className="w-6 h-6" />
        <span className="text-xs font-medium">Image unavailable</span>
      </div>
    );
  }

  const finalSrc = isDirectPublicUrl ? src : objectUrl;
  if (!finalSrc) {
    return (
      <div className="h-40 w-full animate-pulse bg-slate-200/70 dark:bg-slate-800/70" />
    );
  }

  return (
    <img
      src={finalSrc}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
