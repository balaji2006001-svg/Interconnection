import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Lock, Search as SearchIcon, UserCheck, UserPlus } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { FollowStatus, SearchUserResult } from '../types';

export function SearchPage() {
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchUserResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());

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
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F7A7A] shadow-sm"
            autoFocus
          />
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {query.trim().length < 2 ? (
          <EmptyState
            title="Search for people"
            description="Type at least 2 characters above to find someone by their name or @username."
          />
        ) : loading ? (
          <LoadingSpinner label="Searching..." />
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
                  <Link to={`/users/${person.id}`} className="flex items-center gap-3 min-w-0 flex-1">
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
