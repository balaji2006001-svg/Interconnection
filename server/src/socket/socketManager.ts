import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { parse as parseCookie } from 'cookie';
import { SESSION_COOKIE_NAME, isOriginAllowed } from '../config/env';
import { getUserBySessionId } from '../middleware/auth';
import { query, queryOne } from '../database/db';
import {
  canViewActivityStatus,
  getAcceptedConnectionIds,
  getBlockedUserIds,
  getPostSocketAudience,
} from '../services/privacyService';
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

export async function notifyAcceptedConnectionsPresence(
  userId: number,
  isOnline: boolean
): Promise<void> {
  if (!ioInstance) return;
  try {
    const connectionIds = await getAcceptedConnectionIds(userId);
    for (const targetId of connectionIds) {
      if (await canViewActivityStatus(targetId, userId)) {
        emitToUser(targetId, isOnline ? 'connection_online' : 'connection_offline', {
          userId,
          is_online: isOnline,
          last_active_at: new Date().toISOString(),
        });
      }
    }
  } catch (err) {
    console.error('[Socket] Error notifying connection presence:', err);
  }
}

export function initializeSocketIO(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        callback(null, isOriginAllowed(origin));
      },
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    },
    pingInterval: 15000,
    pingTimeout: 10000,
  });

  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      let sessionId: string | undefined;

      const rawCookie = socket.handshake.headers.cookie;
      if (rawCookie) {
        const parsed = parseCookie(rawCookie);
        if (parsed[SESSION_COOKIE_NAME]) {
          sessionId = parsed[SESSION_COOKIE_NAME].trim();
        }
      }

      if (!sessionId && typeof socket.handshake.auth?.token === 'string') {
        const token = socket.handshake.auth.token.trim();
        if (token) sessionId = token;
      }

      if (!sessionId && typeof socket.handshake.headers.authorization === 'string') {
        const match = socket.handshake.headers.authorization.match(/^Bearer\s+(.+)$/i);
        if (match && match[1].trim()) {
          sessionId = match[1].trim();
        }
      }

      if (!sessionId) {
        return next(new Error('Unauthorized'));
      }
      const user = await getUserBySessionId(sessionId);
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

  io.on('connection', async (socket: AuthenticatedSocket) => {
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

    if (wasOffline) {
      void query(`UPDATE users SET last_active_at = NOW() WHERE id = $1`, [user.id]).catch(() => {});
      void notifyAcceptedConnectionsPresence(user.id, true);
    }

    socket.on('join_channel', async (payload: { channelId?: unknown }) => {
      try {
        const channelId = Number(payload?.channelId);
        if (!Number.isInteger(channelId) || channelId <= 0) {
          socket.emit('channel_access_denied', { channelId: payload?.channelId });
          return;
        }

        const channel = await queryOne<{ id: number; visibility: 'public' | 'private' }>(
          `SELECT id, visibility FROM channels WHERE id = $1`,
          [channelId]
        );

        if (!channel) {
          socket.emit('channel_access_denied', { channelId });
          return;
        }

        if (channel.visibility === 'private') {
          const member = await queryOne(
            `SELECT 1 FROM channel_members WHERE channel_id = $1 AND user_id = $2`,
            [channelId, user.id]
          );
          if (!member) {
            socket.emit('channel_access_denied', { channelId });
            return;
          }
        }

        socket.join(`channel:${channelId}`);
      } catch {
        socket.emit('channel_access_denied', { channelId: payload?.channelId });
      }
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
          void query(`UPDATE users SET last_active_at = NOW() WHERE id = $1`, [user.id]).catch(() => {});
          void notifyAcceptedConnectionsPresence(user.id, false);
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

export async function emitPostEvent(
  authorId: number,
  event: string,
  payload: unknown
): Promise<void> {
  if (!ioInstance) return;
  try {
    const audience = await getPostSocketAudience(authorId);
    if (audience.isPrivate) {
      for (const viewerId of audience.allowedUserIds) {
        emitToUser(viewerId, event, payload);
      }
      return;
    }

    const blockedSet = new Set(audience.blockedUserIds);
    for (const socket of ioInstance.sockets.sockets.values()) {
      const authSocket = socket as AuthenticatedSocket;
      const uid = authSocket.data.user?.id;
      if (uid && !blockedSet.has(uid)) {
        socket.emit(event, payload);
      }
    }
  } catch (err) {
    console.error(`[Socket] Error emitting ${event}:`, err);
  }
}

export async function emitToNonBlockedUsers(
  actorId: number,
  event: string,
  payload: unknown
): Promise<void> {
  if (!ioInstance) return;
  try {
    const blockedSet = new Set(await getBlockedUserIds(actorId));
    for (const socket of ioInstance.sockets.sockets.values()) {
      const authSocket = socket as AuthenticatedSocket;
      const uid = authSocket.data.user?.id;
      if (uid && !blockedSet.has(uid)) {
        socket.emit(event, payload);
      }
    }
  } catch (err) {
    console.error(`[Socket] Error emitting ${event}:`, err);
  }
}
