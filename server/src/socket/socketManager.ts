import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { SESSION_COOKIE_NAME } from '../config/env';
import { getUserBySessionId } from '../middleware/auth';
import { db } from '../database/db';
import { PublicUser } from '../types';

interface AuthenticatedSocket extends Socket {
  data: {
    user?: PublicUser;
    sessionId?: string;
  };
}

export interface OnlineUserSummary {
  id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  bio: string;
  created_at: string;
  is_online: true;
}

let ioInstance: SocketIOServer | null = null;
// Map of userId -> Set of connected socket IDs (handles multiple tabs & devices without double counting)
const onlineUserSockets = new Map<number, Set<string>>();

function pruneDeadSockets(): void {
  if (!ioInstance) return;
  const activeSockets = ioInstance.sockets.sockets;
  for (const [userId, socketIds] of onlineUserSockets.entries()) {
    for (const sid of socketIds) {
      if (!activeSockets.has(sid)) {
        socketIds.delete(sid);
      }
    }
    if (socketIds.size === 0) {
      onlineUserSockets.delete(userId);
    }
  }
}

export function getOnlineUserIds(): number[] {
  pruneDeadSockets();
  return Array.from(onlineUserSockets.keys());
}

export function isUserOnline(userId: number): boolean {
  pruneDeadSockets();
  const sockets = onlineUserSockets.get(userId);
  return Boolean(sockets && sockets.size > 0);
}

export function getOnlineUsersList(): OnlineUserSummary[] {
  const onlineIds = getOnlineUserIds();
  if (onlineIds.length === 0) return [];

  const placeholders = onlineIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, full_name, username, profile_image, bio, created_at
       FROM users
       WHERE id IN (${placeholders})
       ORDER BY full_name ASC`
    )
    .all(...onlineIds) as Array<{
      id: number;
      full_name: string;
      username: string;
      profile_image: string | null;
      bio: string;
      created_at: string;
    }>;

  return rows.map((row) => ({ ...row, is_online: true as const }));
}

function broadcastOnlineUsersSync(): void {
  if (!ioInstance) return;
  ioInstance.emit('online_users_sync', { users: getOnlineUsersList() });
}

export function initializeSocketIO(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    pingInterval: 15000,
    pingTimeout: 10000,
  });

  io.use((socket: AuthenticatedSocket, next) => {
    try {
      const rawCookie = socket.handshake.headers.cookie;
      if (!rawCookie) {
        return next(new Error('Unauthorized'));
      }
      const parsed = parseCookie(rawCookie);
      const sessionId = parsed[SESSION_COOKIE_NAME];
      if (!sessionId) {
        return next(new Error('Unauthorized'));
      }
      const user = getUserBySessionId(sessionId);
      if (!user) {
        return next(new Error('Unauthorized'));
      }
      socket.data.user = user;
      socket.data.sessionId = sessionId;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    const user = socket.data.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    socket.join(`user:${user.id}`);

    pruneDeadSockets();
    let sockets = onlineUserSockets.get(user.id);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set<string>();
      onlineUserSockets.set(user.id, sockets);
    }
    sockets.add(socket.id);

    // Immediately give this socket the authoritative deduplicated online list
    socket.emit('online_users_sync', { users: getOnlineUsersList() });

    if (wasOffline) {
      io.emit('user_online', {
        user: {
          id: user.id,
          full_name: user.full_name,
          username: user.username,
          profile_image: user.profile_image,
          bio: user.bio,
          created_at: user.created_at,
          is_online: true,
        },
      });
      broadcastOnlineUsersSync();
    }

    socket.on('join_channel', (payload: { channelId?: unknown }) => {
      const channelId = Number(payload?.channelId);
      if (!Number.isInteger(channelId) || channelId <= 0) {
        socket.emit('channel_access_denied', { channelId: payload?.channelId });
        return;
      }

      const channel = db
        .prepare(`SELECT id, visibility FROM channels WHERE id = ?`)
        .get(channelId) as { id: number; visibility: 'public' | 'private' } | undefined;

      if (!channel) {
        socket.emit('channel_access_denied', { channelId });
        return;
      }

      if (channel.visibility === 'private') {
        const member = db
          .prepare(`SELECT 1 FROM channel_members WHERE channel_id = ? AND user_id = ?`)
          .get(channelId, user.id);
        if (!member) {
          socket.emit('channel_access_denied', { channelId });
          return;
        }
      }

      socket.join(`channel:${channelId}`);
    });

    socket.on('leave_channel', (payload: { channelId?: unknown }) => {
      const channelId = Number(payload?.channelId);
      if (Number.isInteger(channelId) && channelId > 0) {
        socket.leave(`channel:${channelId}`);
      }
    });

    socket.on('disconnect', () => {
      const current = onlineUserSockets.get(user.id);
      if (current) {
        current.delete(socket.id);
        if (current.size === 0) {
          onlineUserSockets.delete(user.id);
          io.emit('user_offline', { userId: user.id });
          broadcastOnlineUsersSync();
        }
      }
    });
  });

  ioInstance = io;
  return io;
}

export function disconnectSessionSockets(sessionId: string): void {
  if (!ioInstance || !sessionId) return;
  for (const socket of ioInstance.sockets.sockets.values()) {
    const authSocket = socket as AuthenticatedSocket;
    if (authSocket.data.sessionId === sessionId) {
      authSocket.disconnect(true);
    }
  }
}

export function emitToAll(event: string, payload: unknown): void {
  if (ioInstance) {
    ioInstance.emit(event, payload);
  }
}

export function emitToUser(userId: number, event: string, payload: unknown): void {
  if (ioInstance) {
    ioInstance.to(`user:${userId}`).emit(event, payload);
  }
}

export function emitToChannel(channelId: number, event: string, payload: unknown): void {
  if (ioInstance) {
    ioInstance.to(`channel:${channelId}`).emit(event, payload);
  }
}

export function evictUserFromChannelRoom(channelId: number, userId: number): void {
  if (!ioInstance) return;
  const roomName = `channel:${channelId}`;
  for (const socket of ioInstance.sockets.sockets.values()) {
    const authSocket = socket as AuthenticatedSocket;
    if (authSocket.data.user?.id === userId) {
      authSocket.leave(roomName);
    }
  }
  ioInstance.to(`user:${userId}`).emit('channel_removed', { channelId });
}
