import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, UserPlus, X } from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { FollowRequestItem } from '../types';
import { formatRelativeTime } from '../utils/format';

export function FollowRequestsPage() {
  const { socket, refreshCounts } = useSocket();
  const { showToast } = useToast();
  const [requests, setRequests] = useState<FollowRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());

  const loadRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getFollowRequests();
      setRequests(res.requests);
    } catch (err) {
      if (!silent) {
        showToast(err instanceof Error ? err.message : 'Failed to load follow requests.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    if (!socket) return;
    const onUpdated = () => {
      void loadRequests(true);
    };
    socket.on('follow_requests_updated', onUpdated);
    return () => {
      socket.off('follow_requests_updated', onUpdated);
    };
  }, [socket, loadRequests]);

  const handleDecision = async (followerId: number, accept: boolean, username: string) => {
    setBusyIds((prev) => new Set(prev).add(followerId));
    try {
      if (accept) {
        await api.acceptFollowRequest(followerId);
        showToast(`Accepted @${username}'s follow request.`, 'success');
      } else {
        await api.declineFollowRequest(followerId);
        showToast(`Declined @${username}'s follow request.`, 'info');
      }
      setRequests((prev) => prev.filter((r) => r.id !== followerId));
      void refreshCounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(followerId);
        return next;
      });
    }
  };

  return (
    <AppLayout>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to="/notifications"
              className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Back to notifications"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Follow Requests</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Approve or decline people asking to follow you
              </p>
            </div>
          </div>
          {requests.length > 0 && (
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300">
              {requests.length} pending
            </span>
          )}
        </div>

        {loading ? (
          <LoadingSpinner label="Loading follow requests..." />
        ) : requests.length === 0 ? (
          <EmptyState
            title="No follow requests"
            description="When someone asks to follow your private account, their request will appear here."
            action={
              <Link
                to="/search"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white"
              >
                <UserPlus className="w-4 h-4" />
                Find People
              </Link>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {requests.map((reqItem) => {
              const busy = busyIds.has(reqItem.id);
              return (
                <div
                  key={reqItem.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3"
                >
                  <Link to={`/users/${reqItem.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar name={reqItem.full_name} src={reqItem.profile_image} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{reqItem.full_name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{reqItem.username} · {formatRelativeTime(reqItem.requested_at)}
                      </p>
                    </div>
                  </Link>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecision(reqItem.id, true, reqItem.username)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-[#1F7A7A] hover:bg-[#196565] text-white disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Accept
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecision(reqItem.id, false, reqItem.username)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
