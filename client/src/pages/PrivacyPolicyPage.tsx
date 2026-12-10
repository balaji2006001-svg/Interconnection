import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Database, KeyRound, Lock, ShieldCheck } from 'lucide-react';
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
          to="/about"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to About
        </Link>
      </header>
      <main className="max-w-3xl mx-auto px-4 pb-16">{children}</main>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <PageFrame>
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1F7A7A] dark:text-teal-400">
            <ShieldCheck className="w-4 h-4" />
            Privacy Policy
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Meshly Privacy Policy
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Effective for Meshly Version 1.0
          </p>
        </div>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-[#1F7A7A]" />
            1. Cloud Storage &amp; Account Data
          </h2>
          <p>
            Meshly runs as a web application backed by Neon PostgreSQL and Cloudinary media storage.
            When you create an account, Meshly stores your full name, username, email address,
            optional bio/avatar, and a salted bcrypt hash of your password. Authentication uses
            HTTP-only session cookies and Bearer tokens so credentials are never exposed.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-500" />
            2. Public vs. Private Channels
          </h2>
          <p>
            <strong>Public channels</strong> are discoverable in channel lists and search by any
            authenticated user on Meshly.
          </p>
          <p>
            <strong>Private channels</strong> are strictly invite-only and enforced by server-side
            authorization middleware, database membership queries, protected media routes, and
            Socket.IO room checks. Non-members cannot view a private channel&apos;s name, description,
            member list, online count, messages, or uploaded photos—even by guessing a channel ID or
            media URL.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#1F7A7A]" />
            3. Private Accounts, Follows, Blocking &amp; Direct Messages
          </h2>
          <p>
            New accounts start private by default, and you can toggle account privacy or activity
            status anytime in Settings. When an account is private, only accepted followers can see
            its posts, comments, likes, and follower lists (enforced on our REST API and Socket.IO
            events). Direct messages are permitted only between accepted connections who have not
            blocked each other, and blocking removes follows in both directions and hides both
            people from each other.
          </p>
        </section>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <Link to="/about" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
            ← Back to About Meshly
          </Link>
          <span className="text-slate-400">Meshly v1.0</span>
        </div>
      </div>
    </PageFrame>
  );
}
