export function LoadingSpinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-500 dark:text-slate-400">
      <div className="w-8 h-8 rounded-full border-3 border-[#1F7A7A]/25 border-t-[#1F7A7A] animate-spin" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function PostSkeleton() {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4 animate-pulse">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-800" />
        <div className="space-y-2 flex-1">
          <div className="h-3.5 w-32 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
      <div className="space-y-2">
        <div className="h-3.5 w-full rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-3.5 w-4/5 rounded bg-slate-200 dark:bg-slate-800" />
      </div>
      <div className="h-44 w-full rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
        <div className="h-28 sm:h-32 bg-slate-200 dark:bg-slate-800" />
        <div className="px-5 sm:px-6 pb-6 space-y-4">
          <div className="-mt-12 flex items-end justify-between">
            <div className="w-24 h-24 rounded-full bg-slate-300 dark:bg-slate-700 ring-4 ring-white dark:ring-slate-900" />
            <div className="h-9 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="space-y-2">
            <div className="h-5 w-44 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3.5 w-28 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      </div>
      <PostSkeleton />
    </div>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-3"
        >
          <div className="w-11 h-11 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-36 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
          </div>
          <div className="h-8 w-20 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
        </div>
      ))}
    </div>
  );
}
