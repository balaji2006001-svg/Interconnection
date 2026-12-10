import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Heart,
  MessageCircle,
  UserPlus,
  UserCheck,
  CheckCheck,
  Lock,
  CheckCircle2,
  XCircle,
  ChevronRight,
} from 'lucide-react';
import { AppLayout } from '../components/AppLayout';
import { Avatar } from '../components/Avatar';
import { EmptyState } from '../components/EmptyState';
import { ListSkeleton } from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { readCache, writeCache } from '../utils/cache';
import { FollowRequestItem, FollowStatus, NotificationItem } from '../types';
import { formatRelativeTime } from '../utils/format';

function groupNotificationsByTime(items: NotificationItem[]): {
  label: string;
  items: NotificationItem[];
}[] {
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * oneDayMs;

  const today: NotificationItem[] = [];
  const thisWeek: NotificationItem[] = [];
  const earlier: NotificationItem[] = [];

  for (const item of items) {
    const age = now - Date.parse(item.created_at);
    if (age < oneDayMs) {
      today.push(item);
    } else if (age < sevenDaysMs) {
      thisWeek.push(item);
    } else {
      earlier.push(item);
    }
  }

  return [
    { label: 'Today', items: today },
    { label: 'This week', items: thisWeek },
    { label: 'Earlier', items: earlier },
  ].filter((g) => g.items.length > 0);
}

export function NotificationsPage() {
  const { user } = useAuth();
  const { socket, setUnreadNotifications, pendingFollowRequests } = useSocket();
  const { showToast } = useToast();
  const notifCacheKey = `notifications_${user?.id ?? 'guest'}`;
  const cachedNotifs = readCache<NotificationItem[]>(notifCacheKey);
  const [notifications, setNotifications] = useState<NotificationItem[]>(cachedNotifs ?? []);
  const [previewRequests, setPreviewRequests] = useState<FollowRequestItem[]>([]);
  const [loading, setLoading] = useState(!cachedNotifs);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [followBackState, setFollowBackState] = useState<Record<number, FollowStatus>>({});

  useEffect(() => {
    setLoadError(null);
    Promise.all([api.getNotifications(), api.getFollowRequests().catch(() => ({ requests: [] }))])
      .then(([res, reqRes]) => {
        writeCache(notifCacheKey, res.notifications);
        setNotifications(res.notifications);
        setUnreadNotifications(res.unreadCount);
        setPreviewRequests(reqRes.requests.slice(0, 3));
      })
      .catch((err) => {
        if (!cachedNotifs) {
          const msg = err instanceof Error ? err.message : 'Failed to load notifications.';
          setLoadError(msg);
          showToast(msg, 'error');
        }
      })
      .finally(() => setLoading(false));
  }, [notifCacheKey, reloadTick, setUnreadNotifications, showToast]);

  useEffect(() => {
    if (!socket) return;

    const onNewNotif = (notif: NotificationItem) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev];
      });
    };

    socket.on('new_notification', onNewNotif);
    return () => {
      socket.off('new_notification', onNewNotif);
    };
  }, [socket]);

  useEffect(() => {
    const silentFetch = () => {
      if (document.visibilityState !== 'visible') return;
      api
        .getNotifications()
        .then((res) => {
          writeCache(notifCacheKey, res.notifications);
          setNotifications((prev) => {
            if (
              prev.length === res.notifications.length &&
              JSON.stringify(prev) === JSON.stringify(res.notifications)
            ) {
              return prev;
            }
            return res.notifications;
          });
          setUnreadNotifications(res.unreadCount);
        })
        .catch(() => {
          // ignore transient background poll errors
        });
    };

    const intervalId = window.setInterval(silentFetch, 12000);
    window.addEventListener('focus', silentFetch);
    document.addEventListener('visibilitychange', silentFetch);
    socket?.on('connect', silentFetch);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentFetch);
      document.removeEventListener('visibilitychange', silentFetch);
      socket?.off('connect', silentFetch);
    };
  }, [socket, notifCacheKey, setUnreadNotifications]);

  const handleMarkRead = async (notif: NotificationItem) => {
    if (notif.is_read) return;
    try {
      const res = await api.markNotificationRead(notif.id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
      setUnreadNotifications(res.unreadCount);
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadNotifications(0);
      showToast('All notifications marked as read.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleFollowBack = async (e: React.MouseEvent, targetUserId: number, username: string) => {
    e.preventDefault();
    e.stopPropagation();
    const current = followBackState[targetUserId] ?? 'none';
    try {
      const res =
        current === 'none'
          ? await api.followUser(targetUserId)
          : await api.unfollowUser(targetUserId);
      setFollowBackState((prev) => ({ ...prev, [targetUserId]: res.follow_status }));
      if (res.follow_status === 'pending') {
        showToast(`Follow request sent to @${username}`, 'info');
      } else if (res.follow_status === 'accepted') {
        showToast(`Following @${username}`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update follow.', 'error');
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const groups = groupNotificationsByTime(notifications);

  return (
    <AppLayout>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Alerts</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Likes, comments, follow requests, and channel updates
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 hover:bg-[#1F7A7A]/20"
            >
              <CheckCheck className="w-4 h-4" />
              Mark all read
            </button>
          )}
        </div>

        <Link
          to="/follow-requests"
          className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#1F7A7A]/40 transition-colors shadow-xs"
        >
          <div className="flex items-center gap-3 min-w-0">
            {previewRequests.length > 0 ? (
              <div className="flex -space-x-2.5 shrink-0">
                {previewRequests.map((reqItem) => (
                  <Avatar
                    key={reqItem.id}
                    name={reqItem.full_name}
                    src={reqItem.profile_image}
                    size="sm"
                    className="ring-2 ring-white dark:ring-slate-900 rounded-full"
                  />
                ))}
              </div>
            ) : (
              <div className="w-10 h-10 rounded-full bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 flex items-center justify-center shrink-0">
                <UserPlus className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold">Follow requests</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {pendingFollowRequests > 0
                  ? `${pendingFollowRequests} pending request${pendingFollowRequests === 1 ? '' : 's'} waiting for review`
                  : 'Review people asking to follow you'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingFollowRequests > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#1F7A7A] text-white">
                {pendingFollowRequests}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </Link>

        {loading ? (
          <ListSkeleton rows={5} />
        ) : loadError ? (
          <EmptyState
            title="Could not load alerts"
            description={loadError}
            action={
              <button
                type="button"
                onClick={() => setReloadTick((t) => t + 1)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[#1F7A7A] hover:bg-[#196666] text-white"
              >
                Retry
              </button>
            }
          />
        ) : notifications.length === 0 ? (
          <EmptyState
            title="No alerts yet"
            description="When people like, comment on your posts, or follow you, notifications will appear here."
          />
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.label} className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 px-1">
                  {group.label}
                </h2>
                <div className="space-y-2">
                  {group.items.map((notif) => {
                    const targetUrl =
                      notif.type === 'follow_request'
                        ? '/follow-requests'
                        : notif.type === 'channel_join_request' ||
                            notif.type === 'channel_join_approved'
                          ? notif.channel_id
                            ? `/channels/${notif.channel_id}`
                            : '/channels'
                          : notif.type === 'channel_join_rejected'
                            ? '/channels'
                            : notif.type === 'follow' ||
                                notif.type === 'follow_accepted' ||
                                !notif.post_id
                              ? `/users/${notif.sender_id}`
                              : `/posts/${notif.post_id}`;

                    const icon =
                      notif.type === 'like' ? (
                        <Heart className="w-3.5 h-3.5 text-rose-500 fill-current" />
                      ) : notif.type === 'comment' ? (
                        <MessageCircle className="w-3.5 h-3.5 text-[#1F7A7A]" />
                      ) : notif.type === 'channel_join_request' ? (
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                      ) : notif.type === 'channel_join_approved' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      ) : notif.type === 'channel_join_rejected' ? (
                        <XCircle className="w-3.5 h-3.5 text-rose-500" />
                      ) : notif.type === 'follow_accepted' ? (
                        <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5 text-[#1F7A7A]" />
                      );

                    const label =
                      notif.type === 'like'
                        ? 'liked your post'
                        : notif.type === 'comment'
                          ? 'commented on your post'
                          : notif.type === 'follow_request'
                            ? 'requested to follow you'
                            : notif.type === 'follow_accepted'
                              ? 'accepted your follow request'
                              : notif.type === 'channel_join_request'
                                ? `requested to join ${notif.channel_name || 'your private channel'}`
                                : notif.type === 'channel_join_approved'
                                  ? `approved your request to join ${notif.channel_name || 'the private channel'}`
                                  : notif.type === 'channel_join_rejected'
                                    ? 'declined your request to join a private channel'
                                    : 'started following you';

                    const canFollowBack =
                      notif.type === 'follow' || notif.type === 'follow_accepted';
                    const fbStatus = followBackState[notif.sender_id] ?? 'none';

                    return (
                      <Link
                        key={notif.id}
                        to={targetUrl}
                        onClick={() => handleMarkRead(notif)}
                        className={`flex items-center gap-3 p-3.5 rounded-2xl border transition-all animate-fade-slide-up ${
                          notif.is_read
                            ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                            : 'bg-[#1F7A7A]/5 dark:bg-teal-950/30 border-[#1F7A7A]/30 shadow-xs'
                        }`}
                      >
                        <div className="relative shrink-0">
                          <Avatar
                            name={notif.sender.full_name}
                            src={notif.sender.profile_image}
                            size="md"
                          />
                          <span className="absolute -bottom-1 -right-1 p-1 rounded-full bg-white dark:bg-slate-900 shadow-xs border border-slate-100 dark:border-slate-800">
                            {icon}
                          </span>
                        </div>

                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-slate-800 dark:text-slate-200 leading-snug">
                            <span className="font-semibold">{notif.sender.full_name}</span>{' '}
                            <span className="text-slate-500 dark:text-slate-400">
                              @{notif.sender.username}
                            </span>{' '}
                            {label}
                          </p>
                          {notif.post_excerpt && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate italic">
                              &ldquo;{notif.post_excerpt}&rdquo;
                            </p>
                          )}
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                            {formatRelativeTime(notif.created_at)}
                          </p>
                        </div>

                        {canFollowBack && (
                          <button
                            type="button"
                            onClick={(e) => void handleFollowBack(e, notif.sender_id, notif.sender.username)}
                            className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                              fbStatus === 'accepted'
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                : fbStatus === 'pending'
                                  ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                  : 'bg-[#1F7A7A] text-white'
                            }`}
                          >
                            {fbStatus === 'accepted'
                              ? 'Following'
                              : fbStatus === 'pending'
                                ? 'Requested'
                                : 'Follow back'}
                          </button>
                        )}

                        {!notif.is_read && !canFollowBack && (
                          <span className="w-2.5 h-2.5 rounded-full bg-[#1F7A7A] shrink-0" />
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
