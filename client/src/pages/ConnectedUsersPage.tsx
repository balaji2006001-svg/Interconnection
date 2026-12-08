import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, UserPlus, UserCheck, Users as UsersIcon } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { UserCard } from '../types';

export function ConnectedUsersPage() {
  const { user: currentUser } = useAuth();
  const { connected, onlineUserIds, socket } = useSocket();
  const { showToast } = useToast();

  const [users, setUsers] = useState<UserCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'online'>('all');

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .getUsers(search.trim())
        .then((res) => {
          if (!cancelled) setUsers(res.users);
        })
        .catch((err) => {
          if (!cancelled) {
            showToast(err instanceof Error ? err.message : 'Failed to load users.', 'error');
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, showToast]);

  useEffect(() => {
    let cancelled = false;

    const silentFetch = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .getUsers(search.trim())
        .then((res) => {
          if (cancelled) return;
          setUsers((prev) => {
            if (
              prev.length === res.users.length &&
              JSON.stringify(prev) === JSON.stringify(res.users)
            ) {
              return prev;
            }
            return res.users;
          });
        })
        .catch(() => {
          // silent background refresh ignores transient errors
        });
    };

    const intervalId = window.setInterval(silentFetch, 10000);
    window.addEventListener('focus', silentFetch);
    document.addEventListener('visibilitychange', silentFetch);
    socket?.on('connect', silentFetch);
    socket?.on('user_profile_updated', silentFetch);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentFetch);
      document.removeEventListener('visibilitychange', silentFetch);
      socket?.off('connect', silentFetch);
      socket?.off('user_profile_updated', silentFetch);
    };
  }, [search, socket]);

  const enrichedUsers = users.map((u) => ({
    ...u,
    is_online: connected ? onlineUserIds.has(u.id) : u.is_online,
  }));

  const displayedUsers =
    filter === 'online' ? enrichedUsers.filter((u) => u.is_online) : enrichedUsers;

  const onlineCount = enrichedUsers.filter((u) => u.is_online).length;

  const handleToggleFollow = async (target: UserCard) => {
    try {
      const res = target.is_following
        ? await api.unfollowUser(target.id)
        : await api.followUser(target.id);
      setUsers((prev) =>
        prev.map((u) =>
          u.id === target.id
            ? { ...u, is_following: res.following, followers_count: res.followers_count }
            : u
        )
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update follow status.', 'error');
    }
  };

  return (
    <AppLayout>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Connected Users</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {onlineCount} online now · {enrichedUsers.length} registered on this network
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-1">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                filter === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Users
            </button>
            <button
              type="button"
              onClick={() => setFilter('online')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                filter === 'online'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Online ({onlineCount})
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people by name or @username..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
          />
        </div>

        {loading ? (
          <LoadingSpinner label="Searching users..." />
        ) : displayedUsers.length === 0 ? (
          <EmptyState
            title={filter === 'online' ? 'No users online matching filter' : 'No users found'}
            description={
              search
                ? `No community members matched "${search}".`
                : 'Invite friends on the same Wi-Fi hotspot to register an account!'
            }
          />
        ) : (
          <div className="grid sm:grid-cols-2 gap-3.5">
            {displayedUsers.map((person) => (
              <div
                key={person.id}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3 animate-fade-slide-up"
              >
                <div className="flex items-start gap-3">
                  <Link to={`/users/${person.id}`} className="shrink-0">
                    <Avatar
                      name={person.full_name}
                      src={person.profile_image}
                      size="md"
                      isOnline={person.is_online}
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to={`/users/${person.id}`}
                        className="font-semibold text-sm truncate hover:text-indigo-600 dark:hover:text-indigo-400"
                      >
                        {person.full_name}
                      </Link>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                          person.is_online
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {person.is_online ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      @{person.username}
                    </p>
                    {person.bio && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 line-clamp-2">
                        {person.bio}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <UsersIcon className="w-3.5 h-3.5" />
                    {person.posts_count ?? 0} posts
                  </span>
                  <div className="flex items-center gap-2">
                    {currentUser?.id !== person.id && (
                      <button
                        type="button"
                        onClick={() => handleToggleFollow(person)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                          person.is_following
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                            : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
                        }`}
                      >
                        {person.is_following ? (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            Following
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3.5 h-3.5" />
                            Follow
                          </>
                        )}
                      </button>
                    )}
                    <Link
                      to={`/users/${person.id}`}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
                    >
                      Profile
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
