import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  PlusSquare,
  Users,
  Bell,
  User as UserIcon,
  Settings,
  Sun,
  Moon,
  LogOut,
  Wifi,
  WifiOff,
  Hash,
  Info,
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
  const { connected, onlineUsers, unreadNotifications } = useSocket();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    showToast('Logged out successfully.', 'info');
    navigate('/login');
  };

  const navItems = [
    { to: '/feed', label: 'Home Feed', icon: Home },
    { to: '/channels', label: 'Channels', icon: Hash },
    { to: '/create', label: 'Create Post', icon: PlusSquare },
    { to: '/users', label: 'Connected Users', icon: Users },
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
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium ${
              connected
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
            }`}
          >
            {connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {onlineUsers.length}
          </span>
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
            className="p-1.5 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                          ? 'bg-gradient-to-r from-blue-600/10 via-indigo-600/10 to-violet-600/10 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
                      }`
                    }
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-5 h-5" />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-gradient-to-r from-blue-600 to-violet-600 text-white">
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
                    <Moon className="w-4 h-4 text-indigo-600" /> Dark Mode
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
                className="flex items-center gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
              >
                <Avatar
                  name={user.full_name}
                  src={user.profile_image}
                  size="sm"
                  isOnline={connected}
                />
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

        {/* Desktop Right Sidebar (Online Users & LAN Status) */}
        <aside className="hidden xl:block w-72 shrink-0 sticky top-0 h-screen py-6 pl-4 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                <h3 className="text-sm font-semibold">Online on Wi-Fi</h3>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
                {onlineUsers.length}
              </span>
            </div>

            {onlineUsers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No users online right now.
              </p>
            ) : (
              <ul className="space-y-2.5 max-h-80 overflow-y-auto">
                {onlineUsers.map((onlineUser) => (
                  <li key={onlineUser.id}>
                    <Link
                      to={`/users/${onlineUser.id}`}
                      className="flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <Avatar
                        name={onlineUser.full_name}
                        src={onlineUser.profile_image}
                        size="sm"
                        isOnline={true}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{onlineUser.full_name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{onlineUser.username}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <Link
              to="/users"
              className="mt-3 block text-center text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline pt-2 border-t border-slate-100 dark:border-slate-800"
            >
              View all users →
            </Link>
          </div>

          <div className="bg-gradient-to-br from-blue-600/10 via-indigo-600/10 to-violet-600/10 border border-indigo-200/60 dark:border-indigo-800/50 rounded-2xl p-4">
            <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300 font-semibold text-sm">
              <Wifi className="w-4 h-4" />
              <span>Local Wi-Fi Mode</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
              Running offline on your local network. All posts, photos, and messages stay on this host.
            </p>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Tab Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around">
        {[
          { to: '/feed', label: 'Feed', icon: Home },
          { to: '/channels', label: 'Channels', icon: Hash },
          { to: '/users', label: 'Users', icon: Users },
          { to: '/create', label: 'Post', icon: PlusSquare },
          {
            to: '/notifications',
            label: 'Alerts',
            icon: Bell,
            badge: unreadNotifications > 0 ? unreadNotifications : undefined,
          },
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
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
              {item.badge !== undefined && (
                <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
