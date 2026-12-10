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
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useSocket } from '../contexts/SocketContext';
import { useToast } from '../contexts/ToastContext';
import { api } from '../services/api';
import { NotificationItem } from '../types';
import { formatRelativeTime } from '../utils/format';

export function NotificationsPage() {
  const { socket, setUnreadNotifications, pendingFollowRequests } = useSocket();
  const { showToast } = useToast();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getNotifications()
      .then((res) => {
        setNotifications(res.notifications);
        setUnreadNotifications(res.unreadCount);
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : 'Failed to load notifications.', 'error');
      })
      .finally(() => setLoading(false));
  }, [setUnreadNotifications, showToast]);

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

    const intervalId = window.setInterval(silentFetch, 10000);
    window.addEventListener('focus', silentFetch);
    document.addEventListener('visibilitychange', silentFetch);
    socket?.on('connect', silentFetch);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', silentFetch);
      document.removeEventListener('visibilitychange', silentFetch);
      socket?.off('connect', silentFetch);
    };
  }, [socket, setUnreadNotifications]);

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

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <AppLayout>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Notifications</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Real-time likes, comments, and followers
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 hover:bg-[#1F7A7A]/20"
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
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#1F7A7A]/10 text-[#1F7A7A] dark:text-teal-300 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold">Follow Requests</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {pendingFollowRequests > 0
                  ? `${pendingFollowRequests} pending request${pendingFollowRequests === 1 ? '' : 's'} waiting for review`
                  : 'Review people asking to follow you'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {pendingFollowRequests > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#1F7A7A] text-white">
                {pendingFollowRequests}
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </div>
        </Link>

        {loading ? (
          <LoadingSpinner label="Loading notifications..." />
        ) : notifications.length === 0 ? (
          <EmptyState
            title="No notifications yet"
            description="When people in the Meshly community like, comment on your posts, or follow you, notifications will appear here."
          />
        ) : (
          <div className="space-y-2.5">
            {notifications.map((notif) => {
              const targetUrl =
                notif.type === 'follow_request'
                  ? '/follow-requests'
                  : notif.type === 'channel_join_request' || notif.type === 'channel_join_approved'
                    ? notif.channel_id
                      ? `/channels/${notif.channel_id}`
                      : '/channels'
                    : notif.type === 'channel_join_rejected'
                      ? '/channels'
                      : notif.type === 'follow' || notif.type === 'follow_accepted' || !notif.post_id
                        ? `/users/${notif.sender_id}`
                        : `/posts/${notif.post_id}`;

              const icon =
                notif.type === 'like' ? (
                  <Heart className="w-4 h-4 text-rose-500 fill-current" />
                ) : notif.type === 'comment' ? (
                  <MessageCircle className="w-4 h-4 text-[#1F7A7A]" />
                ) : notif.type === 'channel_join_request' ? (
                  <Lock className="w-4 h-4 text-amber-500" />
                ) : notif.type === 'channel_join_approved' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                ) : notif.type === 'channel_join_rejected' ? (
                  <XCircle className="w-4 h-4 text-rose-500" />
                ) : notif.type === 'follow_accepted' ? (
                  <UserCheck className="w-4 h-4 text-emerald-500" />
                ) : (
                  <UserPlus className="w-4 h-4 text-[#1F7A7A]" />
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

              return (
                <Link
                  key={notif.id}
                  to={targetUrl}
                  onClick={() => handleMarkRead(notif)}
                  className={`flex items-start gap-3 p-4 rounded-2xl border transition-all animate-fade-slide-up ${
                    notif.is_read
                      ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800'
                      : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/80 shadow-xs'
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
                        (@{notif.sender.username})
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

                  {!notif.is_read && (
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0 mt-1.5" />
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
