import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Globe, Lock, ShieldCheck, Sparkles, RefreshCw } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Logo } from '../components/Logo';
import { useAuth } from '../contexts/AuthContext';

function PageFrame({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user) {
    return <AppLayout>{children}</AppLayout>;
  }
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="max-w-3xl mx-auto px-4 py-5 flex items-center justify-between">
        <Link to="/">
          <Logo size="sm" />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </Link>
      </header>
      <main className="max-w-3xl mx-auto px-4 pb-16">{children}</main>
    </div>
  );
}

export function AboutPage() {
  return (
    <PageFrame>
      <div className="space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">About Meshly</h1>
            <p className="text-base font-semibold text-[#1F7A7A] dark:text-teal-400">
              Bring what matters together.
            </p>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
              Meshly is one app for open communities and private groups. Join public channels to
              meet people and share ideas with everyone, or create a private channel just for your
              team, class, or friends.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Globe className="w-4 h-4 text-[#1F7A7A]" />
                Public channels
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Open to all users. Anyone can find them, join, and take part.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Lock className="w-4 h-4 text-amber-500" />
                Private channels
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Invite-only. The channel&apos;s name, members, messages, and photos are visible only
                to its members. Everyone else cannot see them or find them in search.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <h2 className="text-base font-bold">Built for everyday privacy</h2>
            <ul className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-[#1F7A7A] shrink-0" />
                <span>Private accounts by default with approve-only follow requests</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[#1F7A7A] shrink-0" />
                <span>Share photos and updates only with your followers and channels</span>
              </li>
              <li className="flex items-center gap-2.5">
                <RefreshCw className="w-4 h-4 text-[#1F7A7A] shrink-0" />
                <span>Activity status, direct messaging, and blocking enforced on our servers</span>
              </li>
            </ul>
          </div>

          <div className="p-4 rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60 space-y-2">
            <h2 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-[#1F7A7A]" />
              Your privacy
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              Access to private channels is checked on our servers, not just hidden on screen. You
              decide who joins your channel, and the channel owner can remove members at any time.
            </p>
            <div className="pt-1">
              <Link
                to="/privacy"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline"
              >
                Read our Privacy Policy →
              </Link>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            <span>Version 1.0</span>
            <Link to="/privacy" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
              Privacy Policy
            </Link>
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
