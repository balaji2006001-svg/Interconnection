import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import cookie from 'cookie';
import { SESSION_COOKIE_NAME } from '../config/env';
import { getUserBySessionId } from '../middleware/auth';
import { PublicUser } from '../types';

interface AuthenticatedSocket extends Socket {
  data: {
    user?: PublicUser;
  };
}

let ioInstance: SocketIOServer | null = null;
// Map of userId -> Set of connected socket IDs (handles multiple tabs & devices)
const onlineUserSockets = new Map<number, Set<string>>();

export function initializeSocketIO(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  io.use((socket: AuthenticatedSocket, next) => {
    try {
      const rawCookie = socket.handshake.headers.cookie;
      if (!rawCookie) {
        return next(new Error('Unauthorized'));
      }
      const parsed = cookie.parse(rawCookie);
      const sessionId = parsed[SESSION_COOKIE_NAME];
      if (!sessionId) {
        return next(new Error('Unauthorized'));
      }
      const user = getUserBySessionId(sessionId);
      if (!user) {
        return next(new Error('Unauthorized'));
      }
      socket.data.user = user;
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

    let sockets = onlineUserSockets.get(user.id);
    const wasOffline = !sockets || sockets.size === 0;
    if (!sockets) {
      sockets = new Set<string>();
      onlineUserSockets.set(user.id, sockets);
    }
    sockets.add(socket.id);

    if (wasOffline) {
      io.emit('user_online', {
        user: {
          id: user.id,
          full_name: user.full_name,
          username: user.username,
          profile_image: user.profile_image,
        },
      });
    }

    socket.on('disconnect', () => {
      const current = onlineUserSockets.get(user.id);
      if (!current) return;
      current.delete(socket.id);
      if (current.size === 0) {
        onlineUserSockets.delete(user.id);
        io.emit('user_offline', { userId: user.id });
      }
    });
  });

  ioInstance = io;
  return io;
}

export function getOnlineUserIds(): number[] {
  return Array.from(onlineUserSockets.keys());
}

export function isUserOnline(userId: number): boolean {
  const sockets = onlineUserSockets.get(userId);
  return Boolean(sockets && sockets.size > 0);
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
