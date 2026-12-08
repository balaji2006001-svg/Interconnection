import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wifi,
  Share2,
  ShieldCheck,
  Zap,
  Smartphone,
  ArrowRight,
  Copy,
  Check,
  Sun,
  Moon,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { api } from '../services/api';
import { NetworkInfo } from '../types';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { copyToClipboard } from '../utils/format';

export function WelcomePage() {
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  useEffect(() => {
    api
      .getNetworkInfo()
      .then(setNetworkInfo)
      .catch(() => setNetworkInfo(null));
  }, []);

  const handleCopy = async (url: string) => {
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopiedUrl(url);
      showToast('Local address copied!', 'success');
      setTimeout(() => setCopiedUrl(null), 2000);
    }
  };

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
              <Wifi className="w-3.5 h-3.5" />
              100% Offline Local Wi-Fi &amp; Hotspot Social Network
            </div>

            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
              Bring what matters{' '}
              <span className="bg-gradient-to-r from-[#1F7A7A] via-teal-500 to-emerald-500 dark:from-teal-300 dark:via-teal-400 dark:to-emerald-400 bg-clip-text text-transparent">
                together.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Meshly lets students, teams, and communities on the same Wi-Fi network or mobile
              hotspot share posts, photos, likes, and live comments instantly—without needing an
              internet connection or cloud servers.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm sm:text-base font-semibold bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/25 hover:opacity-95 transition-all"
              >
                Create Account
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm sm:text-base font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all"
              >
                Sign In to Network
              </Link>
            </div>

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
                <h3 className="text-sm font-semibold">Local Photo Sharing</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Upload JPG, PNG, and WEBP images directly to the host device.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-2" />
                <h3 className="text-sm font-semibold">Private &amp; Local</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  SQLite storage, bcrypt passwords, and HTTP-only session cookies.
                </p>
              </div>
            </div>
          </div>

          {/* Local Network Info Card */}
          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 shadow-xl shadow-indigo-500/5 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
                  <Smartphone className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold">Join From Mobile Devices</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Connect phones to the same Wi-Fi or hotspot
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Host Local IPv4 Addresses
                </p>
                {networkInfo && networkInfo.addresses.length > 0 ? (
                  <div className="space-y-2">
                    {networkInfo.addresses.map((addr) => (
                      <div
                        key={`${addr.interfaceName}-${addr.address}`}
                        className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-mono font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                            {addr.url}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {addr.interfaceName}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(addr.url)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 transition-colors shrink-0"
                        >
                          {copiedUrl === addr.url ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400">
                    Open <span className="font-mono font-semibold">http://&lt;HOST-LAN-IP&gt;:3000</span> on
                    connected mobile browsers.
                  </div>
                )}
              </div>

              <ol className="space-y-2 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-4">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>Connect this host laptop and mobile phones to the same Wi-Fi or mobile hotspot.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>Allow port {networkInfo?.port ?? 3000} (Node.js) in Windows Defender Firewall on Private networks.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>Type the IPv4 URL above into Chrome or Safari on your phone—no internet needed.</span>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
