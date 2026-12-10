import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api, getAuthToken } from '../services/api';
import { API_BASE_URL } from '../config/env';
import { DirectMessage, NotificationItem } from '../types';

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineUserIds: Set<number>;
  unreadNotifications: number;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
  pendingFollowRequests: number;
  unreadMessages: number;
  setUnreadMessages: React.Dispatch<React.SetStateAction<number>>;
  refreshCounts: () => Promise<void>;
}

const SocketContext = createContext<SocketContextValue | undefined>(undefined);

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<number>>(new Set());
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingFollowRequests, setPendingFollowRequests] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const refreshCounts = useCallback(async () => {
    try {
      const [notifRes, dmRes] = await Promise.all([
        api.getNotifications(),
        api.getUnreadMessagesCount(),
      ]);
      setUnreadNotifications(notifRes.unreadCount);
      if (typeof notifRes.pendingRequestsCount === 'number') {
        setPendingFollowRequests(notifRes.pendingRequestsCount);
      }
      setUnreadMessages(dmRes.unreadCount);
    } catch {
      // ignore when offline or unauthenticated
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setConnected(false);
      setOnlineUserIds(new Set());
      setUnreadNotifications(0);
      setPendingFollowRequests(0);
      setUnreadMessages(0);
      return;
    }

    const token = getAuthToken();
    const newSocket = io(API_BASE_URL, {
      withCredentials: true,
      ...(token ? { auth: { token } } : {}),
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });

    setSocket(newSocket);

    newSocket.on('connect', () => {
      setConnected(true);
      void refreshCounts();
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
    });

    newSocket.on('connection_online', (payload: { userId: number }) => {
      if (!payload?.userId) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        next.add(payload.userId);
        return next;
      });
    });

    newSocket.on('connection_offline', (payload: { userId: number }) => {
      if (!payload?.userId) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        next.delete(payload.userId);
        return next;
      });
    });

    newSocket.on('follow_requests_updated', () => {
      void refreshCounts();
    });

    newSocket.on('dm_new', (payload: { message?: DirectMessage }) => {
      if (payload?.message && payload.message.sender_id !== user.id) {
        setUnreadMessages((prev) => prev + 1);
      }
    });

    newSocket.on('new_notification', (notif: NotificationItem) => {
      setUnreadNotifications((prev) => prev + 1);
      if (notif.type === 'follow_request') {
        void refreshCounts();
      }

      const actionText =
        notif.type === 'like'
          ? 'liked your post'
          : notif.type === 'comment'
            ? 'commented on your post'
            : notif.type === 'follow'
              ? 'started following you'
              : notif.type === 'follow_request'
                ? 'requested to follow you'
                : notif.type === 'follow_accepted'
                  ? 'accepted your follow request'
                  : notif.type === 'channel_join_request'
                    ? `requested to join ${notif.channel_name || 'your private channel'}`
                    : notif.type === 'channel_join_approved'
                      ? `approved your request to join ${notif.channel_name || 'the private channel'}`
                      : 'declined your private channel join request';
      showToast(`@${notif.sender.username} ${actionText}`, 'info');
    });

    const syncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshCounts();
      }
    }, 12000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshCounts();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(syncTimer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      newSocket.removeAllListeners();
      newSocket.disconnect();
    };
  }, [user?.id, showToast, refreshCounts]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUserIds,
        unreadNotifications,
        setUnreadNotifications,
        pendingFollowRequests,
        unreadMessages,
        setUnreadMessages,
        refreshCounts,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
}
