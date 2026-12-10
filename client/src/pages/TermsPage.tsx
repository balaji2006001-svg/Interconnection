import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, Scale, ShieldAlert, UserCheck } from 'lucide-react';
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

export function TermsPage() {
  return (
    <PageFrame>
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1F7A7A] dark:text-teal-400">
            <FileText className="w-4 h-4" />
            Terms of Service
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Meshly Terms of Service
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Effective for Meshly Version 1.0
          </p>
        </div>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#1F7A7A]" />
            1. Your Account &amp; Eligibility
          </h2>
          <p>
            You are responsible for keeping your password private and for all activity on your
            Meshly account. Provide accurate registration details and use only an email address you
            own. You can switch between private and public visibility or delete your account at any
            time in Settings.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-500" />
            2. Acceptable Conduct &amp; Content
          </h2>
          <p>
            You retain ownership of the posts, photos, comments, and messages you share on Meshly.
            Do not post unlawful, abusive, harassing, non-consensual, or malicious content, spam
            other accounts, or attempt to bypass channel access controls or rate limits.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#1F7A7A]" />
            3. Privacy Controls &amp; Account Deletion
          </h2>
          <p>
            Follow approvals, account blocks, and private channel memberships are enforced by the
            server. Deleting your account from Settings permanently removes your profile, posts,
            likes, comments, follows, direct messages, and uploaded media from Meshly.
          </p>
        </section>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
              Privacy Policy
            </Link>
            <Link to="/about" className="font-semibold text-slate-600 dark:text-slate-300 hover:underline">
              About Meshly
            </Link>
          </div>
          <span className="text-slate-400">Meshly v1.0</span>
        </div>
      </div>
    </PageFrame>
  );
}
