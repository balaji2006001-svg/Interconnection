import { query, queryAll, queryOne } from '../database/db';
import {
  areAcceptedConnections,
  canViewActivityStatus,
  isBlockedBetween,
} from './privacyService';
import { isUserOnline } from '../socket/socketManager';

export interface DirectMessageDTO {
  id: number;
  sender_id: number;
  recipient_id: number;
  content: string;
  read_at: string | null;
  created_at: string;
}

export interface ConversationSummaryDTO {
  peer: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    is_online: boolean;
    last_active_at: string | null;
  };
  last_message: {
    id: number;
    sender_id: number;
    content: string;
    read_at: string | null;
    created_at: string;
  };
  unread_count: number;
  can_message: boolean;
}

export async function canUsersMessage(userA: number, userB: number): Promise<boolean> {
  if (userA === userB) return false;
  if (await isBlockedBetween(userA, userB)) return false;
  return areAcceptedConnections(userA, userB);
}

export async function getTotalUnreadDmCount(userId: number): Promise<number> {
  const row = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM direct_messages dm
     WHERE dm.recipient_id = $1
       AND dm.read_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = dm.sender_id)
            OR (b.blocked_id = $1 AND b.blocker_id = dm.sender_id)
       )`,
    [userId]
  );
  return row?.count ?? 0;
}

export async function listConversationsForUser(
  userId: number
): Promise<ConversationSummaryDTO[]> {
  const rows = await queryAll<{
    peer_id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
    last_active_at: string | null;
    msg_id: number;
    sender_id: number;
    content: string;
    read_at: string | null;
    msg_created_at: string;
    unread_count: number;
  }>(
    `WITH ranked AS (
       SELECT
         CASE WHEN dm.sender_id = $1 THEN dm.recipient_id ELSE dm.sender_id END AS peer_id,
         dm.id AS msg_id,
         dm.sender_id,
         dm.content,
         dm.read_at,
         dm.created_at AS msg_created_at,
         ROW_NUMBER() OVER (
           PARTITION BY CASE WHEN dm.sender_id = $1 THEN dm.recipient_id ELSE dm.sender_id END
           ORDER BY dm.created_at DESC, dm.id DESC
         ) AS rn
       FROM direct_messages dm
       WHERE dm.sender_id = $1 OR dm.recipient_id = $1
     )
     SELECT
       r.peer_id,
       u.full_name,
       u.username,
       u.profile_image,
       u.last_active_at,
       r.msg_id,
       r.sender_id,
       r.content,
       r.read_at,
       r.msg_created_at,
       (
         SELECT COUNT(*)::int
         FROM direct_messages dm2
         WHERE dm2.sender_id = r.peer_id
           AND dm2.recipient_id = $1
           AND dm2.read_at IS NULL
       ) AS unread_count
     FROM ranked r
     JOIN users u ON u.id = r.peer_id
     WHERE r.rn = 1
       AND NOT EXISTS (
         SELECT 1 FROM user_blocks b
         WHERE (b.blocker_id = $1 AND b.blocked_id = r.peer_id)
            OR (b.blocked_id = $1 AND b.blocker_id = r.peer_id)
       )
     ORDER BY r.msg_created_at DESC, r.msg_id DESC`,
    [userId]
  );

  const results: ConversationSummaryDTO[] = [];
  for (const row of rows) {
    const showStatus = await canViewActivityStatus(userId, row.peer_id);
    const onlineNow = showStatus ? isUserOnline(row.peer_id) : false;
    const canMsg = await canUsersMessage(userId, row.peer_id);

    results.push({
      peer: {
        id: row.peer_id,
        full_name: row.full_name,
        username: row.username,
        profile_image: row.profile_image,
        is_online: onlineNow,
        last_active_at: showStatus
          ? onlineNow
            ? new Date().toISOString()
            : row.last_active_at
          : null,
      },
      last_message: {
        id: row.msg_id,
        sender_id: row.sender_id,
        content: row.content,
        read_at: row.read_at,
        created_at: row.msg_created_at,
      },
      unread_count: Number(row.unread_count),
      can_message: canMsg,
    });
  }

  return results;
}

export async function markConversationRead(viewerId: number, peerId: number): Promise<number[]> {
  const rows = await queryAll<{ id: number }>(
    `UPDATE direct_messages
     SET read_at = NOW()
     WHERE sender_id = $1 AND recipient_id = $2 AND read_at IS NULL
     RETURNING id`,
    [peerId, viewerId]
  );
  return rows.map((r) => r.id);
}

export async function listConversationMessages(
  viewerId: number,
  peerId: number,
  beforeId?: number,
  limit = 40
): Promise<{ messages: DirectMessageDTO[]; hasMore: boolean }> {
  const safeLimit = Math.min(Math.max(limit, 1), 80);
  const rows = await queryAll<DirectMessageDTO>(
    `SELECT id, sender_id, recipient_id, content, read_at, created_at
     FROM direct_messages
     WHERE ((sender_id = $1 AND recipient_id = $2)
         OR (sender_id = $2 AND recipient_id = $1))
       AND ($3::int IS NULL OR id < $3)
     ORDER BY id DESC
     LIMIT $4`,
    [viewerId, peerId, beforeId ?? null, safeLimit + 1]
  );

  const hasMore = rows.length > safeLimit;
  const slice = (hasMore ? rows.slice(0, safeLimit) : rows).reverse();
  return { messages: slice, hasMore };
}

export async function createDirectMessage(
  senderId: number,
  recipientId: number,
  content: string
): Promise<DirectMessageDTO> {
  const row = await queryOne<DirectMessageDTO>(
    `INSERT INTO direct_messages (sender_id, recipient_id, content)
     VALUES ($1, $2, $3)
     RETURNING id, sender_id, recipient_id, content, read_at, created_at`,
    [senderId, recipientId, content]
  );

  if (!row) {
    throw new Error('Failed to save direct message.');
  }
  return row;
}

export async function deleteDirectMessageById(
  messageId: number,
  senderId: number
): Promise<{ deleted: boolean; recipientId?: number }> {
  const existing = await queryOne<{ id: number; sender_id: number; recipient_id: number }>(
    `SELECT id, sender_id, recipient_id FROM direct_messages WHERE id = $1`,
    [messageId]
  );
  if (!existing) {
    return { deleted: false };
  }
  if (existing.sender_id !== senderId) {
    const err = new Error('You can only delete your own messages.');
    (err as Error & { status?: number }).status = 403;
    throw err;
  }

  await query(`DELETE FROM direct_messages WHERE id = $1`, [messageId]);
  return { deleted: true, recipientId: existing.recipient_id };
}
