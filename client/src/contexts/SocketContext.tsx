import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api, getAuthToken } from '../services/api';
import { API_BASE_URL } from '../config/env';
import { NotificationItem, UserCard } from '../types';

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineUsers: UserCard[];
  onlineUserIds: Set<number>;
  unreadNotifications: number;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
  refreshOnlineUsers: () => Promise<void>;
}

const SocketContext = createContext<SocketContextValue | undefined>(undefined);

function deduplicateUsers(users: UserCard[]): UserCard[] {
  const map = new Map<number, UserCard>();
  for (const u of users) {
    map.set(u.id, { ...u, is_online: true });
  }
  return Array.from(map.values());
}

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<UserCard[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const refreshOnlineUsers = useCallback(async () => {
    try {
      const res = await api.getOnlineUsers();
      setOnlineUsers(deduplicateUsers(res.users));
    } catch {
      // ignore when offline or unauthenticated
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setConnected(false);
      setOnlineUsers([]);
      setUnreadNotifications(0);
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

    const loadInitialState = async () => {
      try {
        const [onlineRes, notifRes] = await Promise.all([
          api.getOnlineUsers(),
          api.getNotifications(),
        ]);
        setOnlineUsers(deduplicateUsers(onlineRes.users));
        setUnreadNotifications(notifRes.unreadCount);
      } catch {
        // Ignore transient startup errors
      }
    };

    newSocket.on('connect', () => {
      setConnected(true);
      loadInitialState();
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
    });

    newSocket.on('online_users_sync', (payload: { users: UserCard[] }) => {
      if (Array.isArray(payload?.users)) {
        setOnlineUsers(deduplicateUsers(payload.users));
      }
    });

    newSocket.on('user_online', (payload: { user: UserCard }) => {
      if (!payload?.user) return;
      setOnlineUsers((prev) => deduplicateUsers([...prev, payload.user]));
    });

    newSocket.on('user_offline', (payload: { userId: number }) => {
      setOnlineUsers((prev) => prev.filter((u) => u.id !== payload.userId));
    });

    newSocket.on('new_notification', (notif: NotificationItem) => {
      setUnreadNotifications((prev) => prev + 1);
      const actionText =
        notif.type === 'like'
          ? 'liked your post'
          : notif.type === 'comment'
            ? 'commented on your post'
            : notif.type === 'follow'
              ? 'started following you'
              : notif.type === 'channel_join_request'
                ? `requested to join ${notif.channel_name || 'your private channel'}`
                : notif.type === 'channel_join_approved'
                  ? `approved your request to join ${notif.channel_name || 'the private channel'}`
                  : 'declined your private channel join request';
      showToast(`@${notif.sender.username} ${actionText}`, 'info');
    });

    // Silent background reconciliation for unread notifications & online presence
    const syncTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadInitialState();
      }
    }, 10000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        loadInitialState();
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
  }, [user?.id, showToast]);

  const onlineUserIds = useMemo(
    () => new Set(onlineUsers.map((u) => u.id)),
    [onlineUsers]
  );

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUsers,
        onlineUserIds,
        unreadNotifications,
        setUnreadNotifications,
        refreshOnlineUsers,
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
