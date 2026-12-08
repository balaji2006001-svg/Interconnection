import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { api } from '../services/api';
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

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<UserCard[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const refreshOnlineUsers = async () => {
    try {
      const res = await api.getOnlineUsers();
      setOnlineUsers(res.users);
    } catch {
      // ignore when offline or unauthenticated
    }
  };

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setConnected(false);
      setOnlineUsers([]);
      setUnreadNotifications(0);
      return;
    }

    const newSocket = io({
      withCredentials: true,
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
        setOnlineUsers(onlineRes.users);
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

    newSocket.on('user_online', (payload: { user: UserCard }) => {
      setOnlineUsers((prev) => {
        if (prev.some((u) => u.id === payload.user.id)) return prev;
        return [...prev, { ...payload.user, is_online: true }];
      });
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
            : 'started following you';
      showToast(`@${notif.sender.username} ${actionText}`, 'info');
    });

    return () => {
      newSocket.removeAllListeners();
      newSocket.disconnect();
    };
  }, [user?.id]);

  const onlineUserIds = new Set(onlineUsers.map((u) => u.id));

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
