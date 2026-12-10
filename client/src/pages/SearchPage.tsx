import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Compass, History, Lock, Search as SearchIcon, UserCheck, UserPlus, X } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { ListSkeleton } from '../components/LoadingSpinner';
import { thumbnailUrl } from '../config/env';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { FollowStatus, Post, SearchUserResult } from '../types';

interface RecentSearchEntry {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  is_private: boolean;
}

const MAX_RECENT_SEARCHES = 8;

function loadRecentSearches(storageKey: string): RecentSearchEntry[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentSearches(storageKey: string, items: RecentSearchEntry[]): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function SearchPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const storageKey = `meshly_recent_searches_${user?.id ?? 'guest'}`;

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUserResult[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(() =>
    loadRecentSearches(storageKey)
  );
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());
  const [explorePosts, setExplorePosts] = useState<Post[]>([]);

  useEffect(() => {
    setRecentSearches(loadRecentSearches(storageKey));
  }, [storageKey]);

  useEffect(() => {
    api
      .getExplorePosts({ limit: 18, offset: 0 })
      .then((res) => setExplorePosts(res.posts))
      .catch(() => setExplorePosts([]));
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setHasSearched(false);
      setError(null);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.searchUsers(trimmed);
        setResults(res.users);
        setHasSearched(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed. Please try again.');
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, [query]);

  const recordRecentSearch = (person: SearchUserResult) => {
    const entry: RecentSearchEntry = {
      id: person.id,
      full_name: person.full_name,
      username: person.username,
      profile_image: person.profile_image,
      is_private: person.is_private,
    };
    setRecentSearches((prev) => {
      const next = [entry, ...prev.filter((item) => item.id !== person.id)].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      saveRecentSearches(storageKey, next);
      return next;
    });
  };

  const removeRecentItem = (targetId: number) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item.id !== targetId);
      saveRecentSearches(storageKey, next);
      return next;
    });
  };

  const clearAllRecent = () => {
    setRecentSearches([]);
    saveRecentSearches(storageKey, []);
  };

  const handleFollowAction = async (person: SearchUserResult) => {
    setBusyIds((prev) => new Set(prev).add(person.id));
    try {
      const res =
        person.follow_status === 'none'
          ? await api.followUser(person.id)
          : await api.unfollowUser(person.id);
      const nextStatus: FollowStatus = res.follow_status;
      setResults((prev) =>
        prev.map((u) => (u.id === person.id ? { ...u, follow_status: nextStatus } : u))
      );
      if (nextStatus === 'pending') {
        showToast(`Follow request sent to @${person.username}`, 'info');
      } else if (nextStatus === 'accepted') {
        showToast(`Following @${person.username}`, 'success');
      } else if (person.follow_status === 'pending') {
        showToast('Follow request cancelled.', 'info');
      } else {
        showToast(`Unfollowed @${person.username}`, 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update follow status.', 'error');
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(person.id);
        return next;
      });
    }
  };

  return (
    <AppLayout>
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Search</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Find people by name or @username
          </p>
        </div>

        <div className="relative">
          <SearchIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or @username (min 2 characters)..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-10 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A] shadow-sm"
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {query.trim().length < 2 ? (
          <div className="space-y-6">
            {recentSearches.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    Recent searches
                  </span>
                  <button
                    type="button"
                    onClick={clearAllRecent}
                    className="text-xs font-semibold text-[#1F7A7A] dark:text-teal-300 hover:underline"
                  >
                    Clear all
                  </button>
                </div>
                <div className="space-y-2">
                  {recentSearches.map((item) => (
                    <div
                      key={item.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 shadow-xs flex items-center justify-between gap-3"
                    >
                      <Link to={`/users/${item.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar name={item.full_name} src={item.profile_image} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                            <span className="truncate">{item.full_name}</span>
                            {item.is_private && <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{item.username}
                          </p>
                        </div>
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeRecentItem(item.id)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={`Remove @${item.username} from recent searches`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                title="Search for people"
                description="Type at least 2 characters above to find someone by their name or @username."
              />
            )}

            {explorePosts.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <Compass className="w-3.5 h-3.5 text-[#1F7A7A]" />
                  Explore public posts
                </div>
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {explorePosts.map((post) => (
                    <Link
                      key={post.id}
                      to={`/posts/${post.id}`}
                      className="aspect-square rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-800 relative group"
                    >
                      {post.image_path ? (
                        <img
                          src={thumbnailUrl(post.image_path, 480)}
                          alt={post.content || `Post by @${post.author.username}`}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      ) : (
                        <div className="w-full h-full p-2.5 flex items-center justify-center text-center bg-white dark:bg-slate-900">
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-4">
                            {post.content}
                          </p>
                        </div>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : loading ? (
          <ListSkeleton rows={4} />
        ) : hasSearched && results.length === 0 ? (
          <EmptyState
            title="No users found"
            description={`No accounts matched "${query.trim()}".`}
          />
        ) : (
          <div className="space-y-2.5">
            {results.map((person) => {
              const busy = busyIds.has(person.id);
              return (
                <div
                  key={person.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 shadow-sm flex items-center justify-between gap-3"
                >
                  <Link
                    to={`/users/${person.id}`}
                    onClick={() => recordRecentSearch(person)}
                    className="flex items-center gap-3 min-w-0 flex-1"
                  >
                    <Avatar name={person.full_name} src={person.profile_image} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                        <span className="truncate">{person.full_name}</span>
                        {person.is_private && (
                          <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="Private account" />
                        )}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{person.username}
                      </p>
                    </div>
                  </Link>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleFollowAction(person)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 transition-colors disabled:opacity-50 ${
                      person.follow_status === 'accepted'
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                        : person.follow_status === 'pending'
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                          : 'bg-[#1F7A7A] hover:bg-[#196565] text-white'
                    }`}
                  >
                    {person.follow_status === 'accepted' ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        Following
                      </>
                    ) : person.follow_status === 'pending' ? (
                      <>
                        <Clock className="w-3.5 h-3.5" />
                        Requested
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        Follow
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
