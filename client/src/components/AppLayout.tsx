import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  PlusSquare,
  Search,
  Bell,
  MessageCircle,
  User as UserIcon,
  Settings,
  LogOut,
  Hash,
  Info,
} from 'lucide-react';
import { Logo } from './Logo';
import { Avatar } from './Avatar';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { unreadNotifications, pendingFollowRequests, unreadMessages } = useSocket();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const totalAlerts = unreadNotifications + pendingFollowRequests;

  const handleLogout = async () => {
    await logout();
    showToast('Logged out successfully.', 'info');
    navigate('/login');
  };

  const sidebarItems = [
    { to: '/feed', label: 'Home', icon: Home },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/create', label: 'Create', icon: PlusSquare },
    {
      to: '/notifications',
      label: 'Alerts',
      icon: Bell,
      badge: totalAlerts > 0 ? totalAlerts : undefined,
    },
    {
      to: '/messages',
      label: 'Messages',
      icon: MessageCircle,
      badge: unreadMessages > 0 ? unreadMessages : undefined,
    },
    { to: '/channels', label: 'Channels', icon: Hash },
    { to: '/profile', label: 'Profile', icon: UserIcon },
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/about', label: 'About', icon: Info },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Slim Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 pt-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-3 h-14 flex items-center justify-between">
        <Link to="/feed" className="min-h-[44px] flex items-center px-1" aria-label="Meshly Home">
          <Logo size="sm" />
        </Link>
        <div className="flex items-center gap-0.5">
          <Link
            to="/channels"
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
            aria-label="Channels"
          >
            <Hash className="w-5 h-5" />
          </Link>
          <Link
            to="/notifications"
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
            aria-label="Alerts and Notifications"
          >
            <Bell className="w-5 h-5" />
            {totalAlerts > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-rose-600 text-white text-[10px] font-bold">
                {totalAlerts > 99 ? '99+' : totalAlerts}
              </span>
            )}
          </Link>
          <Link
            to="/messages"
            className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
            aria-label="Direct Messages"
          >
            <MessageCircle className="w-5 h-5" />
            {unreadMessages > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-[#1F7A7A] text-white text-[10px] font-bold">
                {unreadMessages > 99 ? '99+' : unreadMessages}
              </span>
            )}
          </Link>
        </div>
      </header>

      <div className="max-w-6xl mx-auto flex justify-center lg:px-6">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:flex flex-col justify-between w-60 shrink-0 sticky top-0 h-screen py-6 pr-4">
          <div className="space-y-5">
            <Link to="/feed" className="block px-2">
              <Logo size="md" showTagline />
            </Link>

            <nav className="space-y-1">
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `min-h-[44px] flex items-center justify-between px-3.5 py-2 rounded-xl text-sm font-medium transition-all active:scale-[0.99] ${
                        isActive
                          ? 'bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 border border-[#1F7A7A]/25'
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

          <div className="space-y-2.5">
            {user && (
              <div className="flex items-center gap-2">
                <Link
                  to="/profile"
                  className="flex-1 min-w-0 flex items-center gap-2.5 p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#1F7A7A]/50 transition-colors"
                >
                  <Avatar name={user.full_name} src={user.profile_image} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{user.full_name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{user.username}
                    </p>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  title="Log out"
                  aria-label="Log out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Main Content Column */}
        <main className="flex-1 min-w-0 max-w-2xl px-3 sm:px-4 py-4 sm:py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Bottom 5-Tab Navigation */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-2 py-1 flex items-center justify-around"
      >
        {[
          { to: '/feed', label: 'Home', icon: Home },
          { to: '/search', label: 'Search', icon: Search },
          { to: '/create', label: 'Create', icon: PlusSquare, isCenter: true },
          {
            to: '/notifications',
            label: 'Alerts',
            icon: Bell,
            badge: totalAlerts > 0 ? totalAlerts : undefined,
          },
          { to: '/profile', label: 'Profile', icon: UserIcon },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `relative min-w-[52px] min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-xl text-[11px] font-medium transition-all active:scale-95 ${
                  item.isCenter
                    ? isActive
                      ? 'text-[#1F7A7A] dark:text-teal-300'
                      : 'text-slate-700 dark:text-slate-200'
                    : isActive
                      ? 'text-[#1F7A7A] dark:text-teal-300'
                      : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              {item.isCenter ? (
                <span className="w-8 h-8 rounded-xl bg-[#1F7A7A] text-white flex items-center justify-center shadow-xs">
                  <Icon className="w-5 h-5" />
                </span>
              ) : (
                <Icon className="w-5 h-5" />
              )}
              {!item.isCenter && <span>{item.label}</span>}
              {item.badge !== undefined && (
                <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
