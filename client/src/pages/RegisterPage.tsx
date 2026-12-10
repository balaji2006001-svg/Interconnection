import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Mail, RefreshCw, UserPlus } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { ApiError, api } from '../services/api';

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function RegisterPage() {
  const { verifyRegistrationCode } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<'form' | 'verify'>('form');

  // Step 1 fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Step 2 fields
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [code, setCode] = useState('');
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  const [error, setError] = useState('');
  const [emailExistsHint, setEmailExistsHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (step !== 'verify') return;
    const timer = window.setInterval(() => {
      setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setEmailExistsHint(false);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username.trim())) {
      setError('Username must be 3-24 characters using only letters, numbers, or underscores.');
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.requestRegistrationCode({
        full_name: fullName.trim(),
        username: username.trim(),
        email: normalizedEmail,
        password,
        confirm_password: confirmPassword,
      });
      setVerifiedEmail(res.email);
      setCode('');
      setExpirySeconds(res.expiresInSeconds || 600);
      setResendCooldown(res.resendCooldownSeconds || 60);
      setStep('verify');
      showToast('Verification code sent! Check your email.', 'success');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_EXISTS') {
        setEmailExistsHint(true);
      }
      if (err instanceof ApiError && err.retryAfterSeconds) {
        setResendCooldown(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : 'Could not send verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleaned = code.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }

    setSubmitting(true);
    try {
      await verifyRegistrationCode(verifiedEmail, cleaned);
      showToast('Login successful', 'success');
      navigate('/feed');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'EMAIL_EXISTS' || err.code === 'USERNAME_EXISTS')) {
        setEmailExistsHint(err.code === 'EMAIL_EXISTS');
      }
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setError('');
    setResending(true);
    try {
      const res = await api.resendRegistrationCode(verifiedEmail);
      setCode('');
      setExpirySeconds(res.expiresInSeconds || 600);
      setResendCooldown(res.resendCooldownSeconds || 60);
      showToast('A new verification code has been sent.', 'success');
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        setResendCooldown(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : 'Could not resend code.');
    } finally {
      setResending(false);
    }
  };

  const handleChangeEmail = () => {
    setError('');
    setEmailExistsHint(false);
    setCode('');
    setStep('form');
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-4 py-10 bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/20">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </Link>
          <Logo size="sm" />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl shadow-indigo-500/5">
          {step === 'form' ? (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-bold">Create your account</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Join Meshly
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300 space-y-1">
                  <p>{error}</p>
                  {emailExistsHint && (
                    <Link
                      to="/login"
                      className="inline-block font-semibold underline text-rose-800 dark:text-rose-200"
                    >
                      Go to Log in →
                    </Link>
                  )}
                </div>
              )}

              <form onSubmit={handleRequestCode} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="aarav_s"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="aarav@example.com"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white shadow-md disabled:opacity-60 transition-all"
                >
                  <UserPlus className="w-4 h-4" />
                  {submitting ? 'Sending verification code...' : 'Continue & Verify Email'}
                </button>
              </form>

              <p className="text-center text-xs text-slate-500 dark:text-slate-400 mt-4 leading-relaxed">
                By creating an account, you agree to our{' '}
                <Link to="/terms" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link to="/privacy" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
                  Privacy Policy
                </Link>
                .
              </p>

              <p className="text-center text-sm text-slate-500 dark:text-slate-400 mt-4">
                Already have an account?{' '}
                <Link to="/login" className="font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline">
                  Log in
                </Link>
              </p>
            </>
          ) : (
            <>
              <div className="mb-5 space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-400 flex items-center justify-center">
                  <Mail className="w-5 h-5" />
                </div>
                <h1 className="text-2xl font-bold">Verify your email</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  We sent a 6-digit code to{' '}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {verifiedEmail}
                  </span>
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300 space-y-1">
                  <p>{error}</p>
                  {emailExistsHint && (
                    <Link
                      to="/login"
                      className="inline-block font-semibold underline text-rose-800 dark:text-rose-200"
                    >
                      Go to Log in →
                    </Link>
                  )}
                </div>
              )}

              <form onSubmit={handleVerifyCode} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      6-Digit Verification Code
                    </label>
                    <span
                      className={`text-xs font-mono font-semibold ${
                        expirySeconds > 0
                          ? 'text-[#1F7A7A] dark:text-teal-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {expirySeconds > 0 ? `Expires in ${formatCountdown(expirySeconds)}` : 'Expired'}
                    </span>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full text-center tracking-[0.5em] font-mono text-xl font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 focus:outline-none focus:ring-2 focus:ring-[#1F7A7A]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || code.length !== 6}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white shadow-md disabled:opacity-60 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? 'Verifying...' : 'Verify & Create Account'}
                </button>
              </form>

              <div className="flex items-center justify-between pt-5 mt-5 border-t border-slate-100 dark:border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendCooldown > 0 || resending}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#1F7A7A] dark:text-teal-400 hover:underline disabled:opacity-50 disabled:no-underline"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                  {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
                </button>

                <button
                  type="button"
                  onClick={handleChangeEmail}
                  className="font-semibold text-slate-600 dark:text-slate-300 hover:underline"
                >
                  Change email
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
