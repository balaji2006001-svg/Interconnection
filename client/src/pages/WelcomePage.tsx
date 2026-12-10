import { Link } from 'react-router-dom';
import {
  Globe,
  Share2,
  ShieldCheck,
  Zap,
  Hash,
  ArrowRight,
  Sun,
  Moon,
  Download,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useTheme } from '../contexts/ThemeContext';
import { usePwaInstall } from '../hooks/usePwaInstall';

export function WelcomePage() {
  const { theme, toggleTheme } = useTheme();
  const { canInstall, isIosSafari, promptInstall } = usePwaInstall();

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-indigo-50/40 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/20">
      {/* Top Navbar */}
      <header className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between">
        <Logo size="md" showTagline />
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <Link
            to="/about"
            className="px-3 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            About
          </Link>
          <Link
            to="/login"
            className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Log in
          </Link>
          <Link
            to="/register"
            className="px-4 py-2 rounded-xl text-sm font-semibold bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/20 hover:opacity-95 transition-opacity"
          >
            Register
          </Link>
        </div>
      </header>

      {/* Hero Section */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-16">
        <div className="grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
              <Globe className="w-3.5 h-3.5" />
              Real-Time Community &amp; Private Channels
            </div>

            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
              Bring what matters{' '}
              <span className="bg-gradient-to-r from-[#1F7A7A] via-teal-500 to-emerald-500 dark:from-teal-300 dark:via-teal-400 dark:to-emerald-400 bg-clip-text text-transparent">
                together.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Meshly lets students, teams, and communities share posts, photos, likes, and live
              comments—plus public and invite-only private channels—from anywhere in real time.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/register"
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm sm:text-base font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white shadow-lg shadow-teal-900/20 transition-all"
              >
                Create Account
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="min-h-[44px] inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm sm:text-base font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-[#1F7A7A]/50 transition-all"
              >
                Sign In
              </Link>
              {canInstall && (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl text-sm sm:text-base font-semibold bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-[#1F7A7A] dark:text-teal-300 hover:bg-teal-100 transition-all"
                >
                  <Download className="w-4 h-4" />
                  Install Meshly
                </button>
              )}
            </div>
            {isIosSafari && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                iPhone &amp; iPad: tap <strong>Share</strong> in Safari, then choose{' '}
                <strong>Add to Home Screen</strong> to install Meshly.
              </p>
            )}

            {/* Feature Grid */}
            <div className="grid sm:grid-cols-3 gap-4 pt-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <Zap className="w-5 h-5 text-indigo-600 dark:text-indigo-400 mb-2" />
                <h3 className="text-sm font-semibold">Real-Time Feed</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Instant posts, likes, comments, and online presence via Socket.IO.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <Share2 className="w-5 h-5 text-violet-600 dark:text-violet-400 mb-2" />
                <h3 className="text-sm font-semibold">Photo Sharing</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Share JPG, PNG, and WEBP images in feeds, profiles, and channels.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-2" />
                <h3 className="text-sm font-semibold">Private Channels</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Server-enforced channel membership, encrypted passwords, and protected media.
                </p>
              </div>
            </div>
          </div>

          {/* Community Highlights Card */}
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 shadow-xl shadow-indigo-500/5 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
                  <Hash className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold">Public &amp; Private Spaces</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Connect with the community or keep groups invite-only
                  </p>
                </div>
              </div>

              <ol className="space-y-3 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-4">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>Verify your email and set up your Meshly profile in seconds.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>Share posts and photos on the live Home Feed and follow people you know.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>Join public channels or request access to password-protected private channels.</span>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
