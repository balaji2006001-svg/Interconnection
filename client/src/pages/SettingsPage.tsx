import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Sun,
  Moon,
  Monitor,
  Lock,
  Shield,
  Eye,
  Ban,
  User as UserIcon,
  LogOut,
  Trash2,
  Download,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { api } from '../services/api';
import { BlockedUserItem } from '../types';

export function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { canInstall, isIosSafari, promptInstall } = usePwaInstall();

  // Edit profile quick form
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Privacy & blocked accounts
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.is_private ?? true));
  const [showActivityStatus, setShowActivityStatus] = useState(
    Boolean(user?.show_activity_status ?? true)
  );
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);

  // Delete account state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    setIsPrivate(Boolean(user?.is_private ?? true));
    setShowActivityStatus(Boolean(user?.show_activity_status ?? true));
  }, [user?.is_private, user?.show_activity_status]);

  useEffect(() => {
    api
      .getBlockedUsers()
      .then((res) => setBlockedUsers(res.users))
      .catch(() => setBlockedUsers([]));
  }, []);

  const handleTogglePrivacy = async (field: 'is_private' | 'show_activity_status') => {
    const nextPrivate = field === 'is_private' ? !isPrivate : isPrivate;
    const nextActivity =
      field === 'show_activity_status' ? !showActivityStatus : showActivityStatus;

    setSavingPrivacy(true);
    try {
      const res = await api.updatePrivacySettings({
        is_private: nextPrivate,
        show_activity_status: nextActivity,
      });
      setUser(res.user);
      setIsPrivate(Boolean(res.user.is_private));
      setShowActivityStatus(Boolean(res.user.show_activity_status));
      if (res.autoApprovedCount && res.autoApprovedCount > 0) {
        showToast(
          `Account is now public. ${res.autoApprovedCount} pending follow request${res.autoApprovedCount === 1 ? '' : 's'} approved.`,
          'success'
        );
      } else {
        showToast('Privacy settings updated.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update privacy settings.', 'error');
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleUnblock = async (targetId: number, username: string) => {
    try {
      await api.unblockUser(targetId);
      setBlockedUsers((prev) => prev.filter((u) => u.id !== targetId));
      showToast(`Unblocked @${username}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not unblock user.', 'error');
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      showToast('Full name must be at least 2 characters.', 'error');
      return;
    }

    const formData = new FormData();
    formData.append('full_name', fullName.trim());
    formData.append('bio', bio.trim());

    setSavingProfile(true);
    try {
      const res = await api.updateProfile(formData);
      setUser(res.user);
      showToast('Profile settings saved!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('New password must be at least 6 characters.', 'error');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      showToast('New passwords do not match.', 'error');
      return;
    }

    setSavingPassword(true);
    try {
      await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast('Password updated successfully!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    showToast('Logged out.', 'info');
    navigate('/login');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      showToast('Enter your current password to confirm deletion.', 'error');
      return;
    }
    setDeletingAccount(true);
    try {
      await api.deleteMyAccount(deletePassword);
      await logout();
      showToast('Your account has been deleted.', 'info');
      navigate('/');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete your account.', 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <AppLayout>
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Settings</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage your account, appearance, and security
          </p>
        </div>

        {/* Theme Selection */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            {theme === 'dark' ? (
              <Moon className="w-4 h-4 text-indigo-500" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
            Appearance Theme
          </h2>
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                theme === 'light'
                  ? 'border-[#1F7A7A] bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sun className="w-4 h-4" />
              Light
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                theme === 'dark'
                  ? 'border-[#1F7A7A] bg-[#1F7A7A]/15 text-[#1F7A7A] dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Moon className="w-4 h-4" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => setTheme('system')}
              className={`min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                theme === 'system'
                  ? 'border-[#1F7A7A] bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Monitor className="w-4 h-4" />
              System
            </button>
          </div>
        </section>

        {/* Edit Profile */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-indigo-500" />
              Account &amp; Profile Details
            </h2>
            <Link to="/profile" className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
              Change avatar on profile →
            </Link>
          </div>

          <form onSubmit={handleProfileSave} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
              <div>
                <span className="font-semibold">Username:</span> @{user?.username}
              </div>
              <div>
                <span className="font-semibold">Email:</span> {user?.email}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Full Name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                maxLength={60}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Bio
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={2}
                maxLength={300}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white disabled:opacity-60"
            >
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </section>

        {/* Account Privacy & Activity Status */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#1F7A7A]" />
            Account Privacy &amp; Activity
          </h2>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="min-w-0">
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#1F7A7A]" />
                  Private account
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  When enabled, only approved followers can view your posts, likes, comments, and followers.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isPrivate}
                disabled={savingPrivacy}
                onClick={() => handleTogglePrivacy('is_private')}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  isPrivate ? 'bg-[#1F7A7A]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    isPrivate ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="min-w-0">
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#1F7A7A]" />
                  Show activity status
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Allow accepted connections to see when you are online or last active.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={showActivityStatus}
                disabled={savingPrivacy}
                onClick={() => handleTogglePrivacy('show_activity_status')}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  showActivityStatus ? 'bg-[#1F7A7A]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    showActivityStatus ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Blocked Accounts */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Ban className="w-4 h-4 text-rose-500" />
            Blocked Accounts
          </h2>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              You have not blocked anyone.
            </p>
          ) : (
            <div className="space-y-2">
              {blockedUsers.map((person) => (
                <div
                  key={person.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={person.full_name} src={person.profile_image} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{person.full_name}</p>
                      <p className="text-xs text-slate-500 truncate">@{person.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblock(person.id, person.username)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#1F7A7A]"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Change Password */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Lock className="w-4 h-4 text-violet-500" />
            Change Password
          </h2>

          <form onSubmit={handlePasswordChange} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Current Password
              </label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-60"
            >
              {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        </section>

        {/* Install Meshly App */}
        {(canInstall || isIosSafari) && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Download className="w-4 h-4 text-[#1F7A7A]" />
                Install Meshly
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {canInstall
                  ? 'Add Meshly to your home screen for full-screen, faster access.'
                  : 'On iPhone/iPad: tap Share in Safari, then choose "Add to Home Screen".'}
              </p>
            </div>
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white transition-colors"
              >
                <Download className="w-4 h-4" />
                Install Meshly
              </button>
            )}
          </section>
        )}

        {/* About, Privacy & Terms */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold">About, Privacy &amp; Terms</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Learn how Meshly privacy controls, channels, and terms work
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/about"
              className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              About Meshly
            </Link>
            <Link
              to="/privacy"
              className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold bg-teal-50 dark:bg-teal-950/60 text-[#1F7A7A] dark:text-teal-300 hover:bg-teal-100"
            >
              Privacy Policy
            </Link>
            <Link
              to="/terms"
              className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              Terms of Service
            </Link>
          </div>
        </section>

        {/* Logout */}
        <section className="bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/50 rounded-2xl p-5 shadow-sm flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-rose-600 dark:text-rose-400">Sign Out</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              End your active session on this browser
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Log Out
          </button>
        </section>

        {/* Delete My Account */}
        <section className="bg-white dark:bg-slate-900 border border-rose-200/80 dark:border-rose-900/60 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                Delete My Account
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Permanently remove your profile, posts, messages, and uploaded photos.
              </p>
            </div>
            {!showDeleteConfirm && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                Delete my account
              </button>
            )}
          </div>

          {showDeleteConfirm && (
            <form
              onSubmit={handleDeleteAccount}
              className="pt-3 border-t border-rose-100 dark:border-rose-900/50 space-y-3"
            >
              <p className="text-xs font-medium text-rose-700 dark:text-rose-300">
                This action cannot be undone. Enter your current password to permanently delete your account.
              </p>
              <input
                type="password"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Enter your current password"
                className="w-full rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/40 dark:bg-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={deletingAccount || !deletePassword}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
                >
                  <Trash2 className="w-4 h-4" />
                  {deletingAccount ? 'Deleting...' : 'Permanently Delete Account'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeletePassword('');
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
