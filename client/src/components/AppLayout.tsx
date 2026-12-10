import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  PlusSquare,
  Search,
  Bell,
  User as UserIcon,
  Settings,
  Sun,
  Moon,
  LogOut,
  Hash,
  Info,
  UserPlus,
} from 'lucide-react';
import { Logo } from './Logo';
import { Avatar } from './Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { unreadNotifications, pendingFollowRequests } = useSocket();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const totalAlerts = unreadNotifications + pendingFollowRequests;

  const handleLogout = async () => {
    await logout();
    showToast('Logged out successfully.', 'info');
    navigate('/login');
  };

  const navItems = [
    { to: '/feed', label: 'Home Feed', icon: Home },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/channels', label: 'Channels', icon: Hash },
    { to: '/create', label: 'Create Post', icon: PlusSquare },
    {
      to: '/follow-requests',
      label: 'Follow Requests',
      icon: UserPlus,
      badge: pendingFollowRequests > 0 ? pendingFollowRequests : undefined,
    },
    {
      to: '/notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadNotifications > 0 ? unreadNotifications : undefined,
    },
    { to: '/profile', label: 'My Profile', icon: UserIcon },
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/about', label: 'About', icon: Info },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 h-14 flex items-center justify-between">
        <Link to="/feed">
          <Logo size="sm" />
        </Link>
        <div className="flex items-center gap-1.5">
          <Link
            to="/notifications"
            className="relative p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {totalAlerts > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-rose-600 text-white text-[10px] font-bold">
                {totalAlerts > 99 ? '99+' : totalAlerts}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <Link
            to="/settings"
            className="p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Settings"
          >
            <Settings className="w-5 h-5" />
          </Link>
        </div>
      </header>

      <div className="max-w-7xl mx-auto flex justify-center md:px-4 lg:px-6">
        {/* Desktop Left Sidebar */}
        <aside className="hidden md:flex flex-col justify-between w-64 shrink-0 sticky top-0 h-screen py-6 pr-4">
          <div className="space-y-6">
            <Link to="/feed" className="block px-2">
              <Logo size="md" showTagline />
            </Link>

            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                        isActive
                          ? 'bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 border border-[#1F7A7A]/25 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-5 h-5" />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-[#1F7A7A] text-white">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {theme === 'dark' ? (
                  <>
                    <Sun className="w-4 h-4 text-amber-400" /> Light Mode
                  </>
                ) : (
                  <>
                    <Moon className="w-4 h-4 text-[#1F7A7A]" /> Dark Mode
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            {user && (
              <Link
                to="/profile"
                className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#1F7A7A]/50 transition-colors"
              >
                <Avatar name={user.full_name} src={user.profile_image} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{user.full_name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    @{user.username}
                  </p>
                </div>
              </Link>
            )}
          </div>
        </aside>

        {/* Main Content Column */}
        <main className="flex-1 min-w-0 max-w-2xl px-3 sm:px-4 py-4 sm:py-6 pb-24 md:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around">
        {[
          { to: '/feed', label: 'Feed', icon: Home },
          { to: '/search', label: 'Search', icon: Search },
          { to: '/create', label: 'Post', icon: PlusSquare },
          { to: '/channels', label: 'Channels', icon: Hash },
          { to: '/profile', label: 'Profile', icon: UserIcon },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'text-[#1F7A7A] dark:text-teal-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
