import React from 'react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center flex flex-col items-center animate-fade-slide-up">
      <div className="w-24 h-24 mb-4 rounded-2xl bg-gradient-to-br from-blue-50 to-violet-50 dark:from-blue-950/50 dark:to-violet-950/50 flex items-center justify-center border border-indigo-100 dark:border-indigo-900/50">
        <svg viewBox="0 0 80 80" fill="none" className="w-16 h-16">
          <circle cx="40" cy="40" r="28" className="stroke-indigo-200 dark:stroke-indigo-800" strokeWidth="2" strokeDasharray="4 4" />
          <circle cx="26" cy="42" r="6" className="fill-blue-500/80" />
          <circle cx="54" cy="30" r="6" className="fill-violet-500/80" />
          <circle cx="52" cy="52" r="5" className="fill-indigo-500/80" />
          <path d="M31.5 39.5L48.5 32.5M31.5 44L47 50.5" className="stroke-indigo-400 dark:stroke-indigo-500" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </div>
      <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="text-sm text-slate-500 dark:text-slate-400 max-w-sm mt-1.5 leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
