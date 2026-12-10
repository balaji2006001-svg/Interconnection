import { Request, Response } from 'express';
import { queryOne } from '../database/db';
import {
  canUsersMessage,
  createDirectMessage,
  deleteDirectMessageById,
  getTotalUnreadDmCount,
  listConversationMessages,
  listConversationsForUser,
  markConversationRead,
} from '../services/dmService';
import { canViewActivityStatus, isBlockedBetween } from '../services/privacyService';
import { emitToUser, isUserOnline } from '../socket/socketManager';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

export async function getConversations(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const [conversations, unreadCount] = await Promise.all([
    listConversationsForUser(userId),
    getTotalUnreadDmCount(userId),
  ]);
  res.status(200).json({ conversations, unreadCount });
}

export async function getUnreadMessagesCount(req: Request, res: Response): Promise<void> {
  const unreadCount = await getTotalUnreadDmCount(req.user!.id);
  res.status(200).json({ unreadCount });
}

export async function getConversationThread(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const peerId = parsePositiveInt(req.params.userId);
  if (!peerId || peerId === viewerId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (await isBlockedBetween(viewerId, peerId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const peer = await queryOne<{
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    last_active_at: string | null;
  }>(
    `SELECT id, full_name, username, profile_image, last_active_at FROM users WHERE id = $1`,
    [peerId]
  );

  if (!peer) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const allowed = await canUsersMessage(viewerId, peerId);
  if (!allowed) {
    res.status(403).json({
      error: 'You can message this user only after an accepted follow between you.',
    });
    return;
  }

  const beforeId = req.query.beforeId ? parsePositiveInt(req.query.beforeId) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 40;

  const markedIds = await markConversationRead(viewerId, peerId);
  if (markedIds.length > 0) {
    emitToUser(peerId, 'dm_seen', {
      peerId: viewerId,
      messageIds: markedIds,
      readAt: new Date().toISOString(),
    });
  }

  const [{ messages, hasMore }, showStatus, unreadCount] = await Promise.all([
    listConversationMessages(viewerId, peerId, beforeId ?? undefined, Number.isFinite(limit) ? limit : 40),
    canViewActivityStatus(viewerId, peerId),
    getTotalUnreadDmCount(viewerId),
  ]);

  const onlineNow = showStatus ? isUserOnline(peerId) : false;

  res.status(200).json({
    peer: {
      id: peer.id,
      full_name: peer.full_name,
      username: peer.username,
      profile_image: peer.profile_image,
      is_online: onlineNow,
      last_active_at: showStatus
        ? onlineNow
          ? new Date().toISOString()
          : peer.last_active_at
        : null,
    },
    canMessage: true,
    messages,
    hasMore,
    unreadCount,
  });
}

export async function sendDirectMessage(req: Request, res: Response): Promise<void> {
  const senderId = req.user!.id;
  const recipientId = parsePositiveInt(req.params.userId);
  if (!recipientId || recipientId === senderId) {
    res.status(400).json({ error: 'Invalid recipient.' });
    return;
  }

  if (await isBlockedBetween(senderId, recipientId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const allowed = await canUsersMessage(senderId, recipientId);
  if (!allowed) {
    res.status(403).json({
      error: 'Direct messages are available only between accepted followers.',
    });
    return;
  }

  const content = sanitizeText(req.body.content);
  if (!content) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  if (content.length > 2000) {
    res.status(400).json({ error: 'Message cannot exceed 2000 characters.' });
    return;
  }

  const message = await createDirectMessage(senderId, recipientId, content);

  emitToUser(recipientId, 'dm_new', { message });
  emitToUser(senderId, 'dm_new', { message });

  res.status(201).json({ message });
}

export async function markThreadAsRead(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const peerId = parsePositiveInt(req.params.userId);
  if (!peerId || peerId === viewerId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  const allowed = await canUsersMessage(viewerId, peerId);
  if (!allowed) {
    res.status(403).json({ error: 'Not allowed.' });
    return;
  }

  const markedIds = await markConversationRead(viewerId, peerId);
  if (markedIds.length > 0) {
    emitToUser(peerId, 'dm_seen', {
      peerId: viewerId,
      messageIds: markedIds,
      readAt: new Date().toISOString(),
    });
  }

  const unreadCount = await getTotalUnreadDmCount(viewerId);
  res.status(200).json({ unreadCount, markedIds });
}

export async function deleteDirectMessage(req: Request, res: Response): Promise<void> {
  const messageId = parsePositiveInt(req.params.messageId);
  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }

  try {
    const result = await deleteDirectMessageById(messageId, req.user!.id);
    if (!result.deleted) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    if (result.recipientId) {
      emitToUser(result.recipientId, 'dm_deleted', { messageId, senderId: req.user!.id });
    }
    emitToUser(req.user!.id, 'dm_deleted', { messageId, senderId: req.user!.id });

    res.status(200).json({ message: 'Message deleted.', messageId });
  } catch (err) {
    const typed = err as Error & { status?: number };
    if (typed.status === 403) {
      res.status(403).json({ error: typed.message });
      return;
    }
    throw err;
  }
}
