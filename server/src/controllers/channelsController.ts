import fs from 'fs';
import path from 'path';
import bcrypt from 'bcrypt';
import { Request, Response } from 'express';
import { PRIVATE_CHANNEL_UPLOADS_DIR } from '../config/env';
import {
  generateUniqueChannelCode,
  query,
  queryAll,
  queryOne,
  withTransaction,
} from '../database/db';
import {
  deleteChannelMedia,
  loadChannelMedia,
  uploadPrivateChannelMedia,
  verifyImageMagicBytesBuffer,
} from '../services/mediaStorageService';
import {
  getChannelAdminUserIds,
  getChannelDTOForUser,
  getChannelMessageById,
  getChannelOnlineInfo,
  getRawChannelById,
  getUserChannelRole,
  listChannelMembers,
  listChannelMessages,
  listPendingJoinRequests,
  listUserJoinRequests,
  listVisibleChannels,
} from '../services/channelService';
import { createNotification } from '../services/notificationService';
import {
  emitToAll,
  emitToChannel,
  emitToUser,
  evictUserFromChannelRoom,
} from '../socket/socketManager';
import { ChannelRecord, ChannelVisibility } from '../types';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

const BCRYPT_ROUNDS = 12;
const JOIN_RATE_LIMIT_MAX_FAILED = 5;
const JOIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const REJECTION_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function parseDbTimestampMs(val: Date | string | null | undefined): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  return Date.parse(val);
}

async function recordFailedJoinAttempt(
  userId: number
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const now = Date.now();
  const row = await queryOne<{
    user_id: number;
    failed_count: number;
    window_started_at: Date | string;
    locked_until: Date | string | null;
  }>(`SELECT * FROM channel_join_attempts WHERE user_id = $1`, [userId]);

  if (!row) {
    await query(
      `INSERT INTO channel_join_attempts (user_id, failed_count, window_started_at, locked_until)
       VALUES ($1, 1, $2, NULL)`,
      [userId, new Date(now).toISOString()]
    );
    return { locked: false, retryAfterSeconds: 0 };
  }

  const windowStartMs = parseDbTimestampMs(row.window_started_at);
  const withinWindow = windowStartMs > 0 && now - windowStartMs < JOIN_RATE_LIMIT_WINDOW_MS;
  const nextCount = withinWindow ? row.failed_count + 1 : 1;
  const nextWindowStart = withinWindow
    ? new Date(windowStartMs).toISOString()
    : new Date(now).toISOString();
  const lockedUntil =
    nextCount >= JOIN_RATE_LIMIT_MAX_FAILED
      ? new Date(now + JOIN_RATE_LIMIT_WINDOW_MS).toISOString()
      : null;

  await query(
    `UPDATE channel_join_attempts
     SET failed_count = $1, window_started_at = $2, locked_until = $3
     WHERE user_id = $4`,
    [nextCount, nextWindowStart, lockedUntil, userId]
  );

  return {
    locked: Boolean(lockedUntil),
    retryAfterSeconds: lockedUntil ? Math.ceil(JOIN_RATE_LIMIT_WINDOW_MS / 1000) : 0,
  };
}

export async function getChannels(req: Request, res: Response): Promise<void> {
  const viewerId = req.user!.id;
  const searchQuery = sanitizeText(req.query.q);
  const channels = await listVisibleChannels(viewerId, searchQuery);
  res.status(200).json({ channels });
}

export async function createChannel(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const name = sanitizeText(req.body.name);
  const description = sanitizeText(req.body.description);
  const rawVisibility = sanitizeText(req.body.visibility).toLowerCase();
  const visibility: ChannelVisibility = rawVisibility === 'private' ? 'private' : 'public';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (rawVisibility && rawVisibility !== 'public' && rawVisibility !== 'private') {
    res.status(400).json({ error: 'Visibility must be either "public" or "private".' });
    return;
  }

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Channel name must be between 2 and 60 characters.' });
    return;
  }

  if (description.length > 300) {
    res.status(400).json({ error: 'Description cannot exceed 300 characters.' });
    return;
  }

  let passwordHash: string | null = null;
  if (visibility === 'private') {
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        error: 'Private channels require a password between 6 and 128 characters.',
      });
      return;
    }
    passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  const channelId = await withTransaction(async (client) => {
    const channelCode = visibility === 'private' ? await generateUniqueChannelCode(client) : null;
    const inserted = await client.query<{ id: number }>(
      `INSERT INTO channels (name, description, visibility, channel_code, password_hash, owner_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [name, description, visibility, channelCode, passwordHash, user.id]
    );

    const newId = inserted.rows[0].id;
    await client.query(
      `INSERT INTO channel_members (channel_id, user_id, role)
       VALUES ($1, $2, 'owner')`,
      [newId, user.id]
    );

    return newId;
  });

  const channel = await getChannelDTOForUser(channelId, user.id);

  if (visibility === 'public' && channel) {
    emitToAll('public_channel_created', {
      channel: { ...channel, is_member: false, my_role: null, channel_code: null },
    });
  }

  res.status(201).json({ channel });
}

export async function getChannelDetails(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channelId = req.channel!.id;

  const channel = await getChannelDTOForUser(channelId, user.id);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const [members, onlineInfo, messages, joinRequests] = await Promise.all([
    listChannelMembers(channelId),
    getChannelOnlineInfo(channelId),
    listChannelMessages(channelId),
    req.channelRole === 'owner' || req.channelRole === 'admin'
      ? listPendingJoinRequests(channelId)
      : Promise.resolve([]),
  ]);

  res.status(200).json({
    channel,
    members,
    online_count: onlineInfo.online_count,
    online_user_ids: onlineInfo.online_user_ids,
    messages,
    joinRequests,
  });
}

export async function updateChannel(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  const name = req.body.name !== undefined ? sanitizeText(req.body.name) : channel.name;
  const description =
    req.body.description !== undefined ? sanitizeText(req.body.description) : channel.description;
  const rawVisibility =
    req.body.visibility !== undefined
      ? sanitizeText(req.body.visibility).toLowerCase()
      : channel.visibility;

  if (rawVisibility !== 'public' && rawVisibility !== 'private') {
    res.status(400).json({ error: 'Visibility must be either "public" or "private".' });
    return;
  }

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Channel name must be between 2 and 60 characters.' });
    return;
  }

  if (description.length > 300) {
    res.status(400).json({ error: 'Description cannot exceed 300 characters.' });
    return;
  }

  let nextCode = channel.channel_code;
  let nextHash = channel.password_hash;

  if (rawVisibility === 'private') {
    if (!nextCode) nextCode = await generateUniqueChannelCode();
    if (!nextHash && typeof req.body.password === 'string' && req.body.password.length >= 6) {
      nextHash = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
    }
  } else {
    nextCode = null;
    nextHash = null;
  }

  await query(
    `UPDATE channels SET name = $1, description = $2, visibility = $3, channel_code = $4, password_hash = $5 WHERE id = $6`,
    [name, description, rawVisibility, nextCode, nextHash, channel.id]
  );

  const updated = await getChannelDTOForUser(channel.id, req.user!.id);
  emitToChannel(channel.id, 'channel_updated', { channel: updated });
  res.status(200).json({ channel: updated });
}

export async function deleteChannel(req: Request, res: Response): Promise<void> {
  const channelId = req.channel!.id;
  const mediaRows = await queryAll<{ media_path: string }>(
    `SELECT media_path FROM channel_messages WHERE channel_id = $1 AND media_path IS NOT NULL`,
    [channelId]
  );

  await query(`DELETE FROM channels WHERE id = $1`, [channelId]);

  await Promise.allSettled(
    mediaRows.map((row) => deleteChannelMedia(channelId, row.media_path))
  );

  const mediaDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  if (mediaDir.startsWith(PRIVATE_CHANNEL_UPLOADS_DIR + path.sep) && fs.existsSync(mediaDir)) {
    try {
      fs.rmSync(mediaDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  emitToChannel(channelId, 'channel_deleted', { channelId });
  res.status(200).json({ message: 'Channel deleted.' });
}

export async function joinPublicChannel(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = await getRawChannelById(channelId);
  if (!channel || channel.visibility === 'private') {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const blocked = await queryOne(
    `SELECT 1 FROM channel_blocks WHERE channel_id = $1 AND user_id = $2`,
    [channelId, user.id]
  );
  if (blocked) {
    res.status(403).json({ error: 'You cannot join this channel.' });
    return;
  }

  await query(
    `INSERT INTO channel_members (channel_id, user_id, role)
     VALUES ($1, $2, 'member')
     ON CONFLICT (channel_id, user_id) DO NOTHING`,
    [channelId, user.id]
  );

  const [dto, members, onlineInfo] = await Promise.all([
    getChannelDTOForUser(channelId, user.id),
    listChannelMembers(channelId),
    getChannelOnlineInfo(channelId),
  ]);

  emitToChannel(channelId, 'channel_members_updated', {
    channelId,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ channel: dto, members });
}

export async function requestJoinPrivateChannel(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channelCode = sanitizeText(req.body.channel_code ?? req.body.channelCode).toUpperCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!channelCode || !password) {
    res.status(400).json({ error: 'Channel code and password are required.' });
    return;
  }

  const attemptRow = await queryOne<{
    user_id: number;
    failed_count: number;
    window_started_at: Date | string;
    locked_until: Date | string | null;
  }>(`SELECT * FROM channel_join_attempts WHERE user_id = $1`, [user.id]);

  if (attemptRow?.locked_until) {
    const lockedUntilMs = parseDbTimestampMs(attemptRow.locked_until);
    const now = Date.now();
    if (lockedUntilMs > now) {
      const waitMin = Math.max(1, Math.ceil((lockedUntilMs - now) / 60000));
      res.status(429).json({
        error: `Too many wrong join attempts. Please wait about ${waitMin} minute(s) before trying again.`,
        retryAfterSeconds: Math.ceil((lockedUntilMs - now) / 1000),
      });
      return;
    }
  }

  const channel = await queryOne<ChannelRecord>(
    `SELECT id, name, description, visibility, channel_code, password_hash, owner_id, created_at
     FROM channels
     WHERE channel_code = $1 AND visibility = 'private'`,
    [channelCode]
  );

  if (!channel || !channel.password_hash) {
    const rate = await recordFailedJoinAttempt(user.id);
    if (rate.locked) {
      res.status(429).json({
        error: 'Too many wrong join attempts. Please wait 15 minutes before trying again.',
        retryAfterSeconds: rate.retryAfterSeconds,
      });
      return;
    }
    res.status(401).json({ error: 'Invalid code or password' });
    return;
  }

  const passwordValid = await bcrypt.compare(password, channel.password_hash);
  if (!passwordValid) {
    const rate = await recordFailedJoinAttempt(user.id);
    if (rate.locked) {
      res.status(429).json({
        error: 'Too many wrong join attempts. Please wait 15 minutes before trying again.',
        retryAfterSeconds: rate.retryAfterSeconds,
      });
      return;
    }
    res.status(401).json({ error: 'Invalid code or password' });
    return;
  }

  await query(`DELETE FROM channel_join_attempts WHERE user_id = $1`, [user.id]);

  const existingRole = await getUserChannelRole(channel.id, user.id);
  if (existingRole) {
    res.status(409).json({ error: 'You are already a member of this channel.' });
    return;
  }

  const blocked = await queryOne(
    `SELECT 1 FROM channel_blocks WHERE channel_id = $1 AND user_id = $2`,
    [channel.id, user.id]
  );
  if (blocked) {
    res.status(403).json({ error: 'You are not allowed to request access to this channel.' });
    return;
  }

  const existingPending = await queryOne<{ id: number }>(
    `SELECT id FROM channel_join_requests
     WHERE channel_id = $1 AND user_id = $2 AND status = 'pending'`,
    [channel.id, user.id]
  );
  if (existingPending) {
    res.status(409).json({ error: 'You already have a pending request for this channel.' });
    return;
  }

  const lastRejected = await queryOne<{ reviewed_at: Date | string | null }>(
    `SELECT reviewed_at FROM channel_join_requests
     WHERE channel_id = $1 AND user_id = $2 AND status = 'rejected'
     ORDER BY reviewed_at DESC, id DESC
     LIMIT 1`,
    [channel.id, user.id]
  );

  if (lastRejected?.reviewed_at) {
    const rejectedAtMs = parseDbTimestampMs(lastRejected.reviewed_at);
    const now = Date.now();
    if (rejectedAtMs > 0 && now - rejectedAtMs < REJECTION_COOLDOWN_MS) {
      const hoursLeft = Math.max(
        1,
        Math.ceil((REJECTION_COOLDOWN_MS - (now - rejectedAtMs)) / (60 * 60 * 1000))
      );
      res.status(429).json({
        error: `Your previous request was rejected. You can request again in about ${hoursLeft} hour(s).`,
      });
      return;
    }
  }

  const createdRequest = await queryOne<{
    id: number;
    status: 'pending';
    created_at: string;
  }>(
    `INSERT INTO channel_join_requests (channel_id, user_id, status)
     VALUES ($1, $2, 'pending')
     RETURNING id, status, created_at`,
    [channel.id, user.id]
  );

  const adminIds = await getChannelAdminUserIds(channel.id);
  for (const adminId of adminIds) {
    await createNotification({
      recipientId: adminId,
      senderId: user.id,
      type: 'channel_join_request',
      channelId: channel.id,
    });
  }

  emitToChannel(channel.id, 'channel_requests_updated', { channelId: channel.id });

  res.status(201).json({
    message: 'Request sent, waiting for admin approval',
    request: {
      id: createdRequest!.id,
      channel_id: null,
      channel_name: null,
      status: createdRequest!.status,
      created_at: createdRequest!.created_at,
      reviewed_at: null,
    },
  });
}

export async function getMyJoinRequests(req: Request, res: Response): Promise<void> {
  const requests = await listUserJoinRequests(req.user!.id);
  res.status(200).json({ requests });
}

export async function cancelMyJoinRequest(req: Request, res: Response): Promise<void> {
  const requestId = parsePositiveInt(req.params.requestId);
  if (!requestId) {
    res.status(400).json({ error: 'Invalid request ID.' });
    return;
  }

  const existing = await queryOne<{
    id: number;
    channel_id: number;
    user_id: number;
    status: string;
  }>(`SELECT id, channel_id, user_id, status FROM channel_join_requests WHERE id = $1`, [
    requestId,
  ]);

  if (!existing || existing.user_id !== req.user!.id) {
    res.status(404).json({ error: 'Join request not found.' });
    return;
  }

  if (existing.status !== 'pending') {
    res.status(400).json({ error: 'Only pending requests can be cancelled.' });
    return;
  }

  await query(`UPDATE channel_join_requests SET status = 'cancelled' WHERE id = $1`, [requestId]);
  emitToChannel(existing.channel_id, 'channel_requests_updated', {
    channelId: existing.channel_id,
  });

  res.status(200).json({ message: 'Join request cancelled.' });
}

export async function getChannelJoinRequests(req: Request, res: Response): Promise<void> {
  const requests = await listPendingJoinRequests(req.channel!.id);
  res.status(200).json({ requests });
}

export async function approveChannelJoinRequest(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  const reviewer = req.user!;
  const requestId = parsePositiveInt(req.params.requestId);

  if (!requestId) {
    res.status(400).json({ error: 'Invalid request ID.' });
    return;
  }

  const joinReq = await queryOne<{
    id: number;
    channel_id: number;
    user_id: number;
    status: string;
  }>(
    `SELECT id, channel_id, user_id, status
     FROM channel_join_requests
     WHERE id = $1 AND channel_id = $2`,
    [requestId, channel.id]
  );

  if (!joinReq) {
    res.status(404).json({ error: 'Join request not found.' });
    return;
  }

  if (joinReq.status !== 'pending') {
    res.status(400).json({ error: `Request is already ${joinReq.status}.` });
    return;
  }

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO channel_members (channel_id, user_id, role)
       VALUES ($1, $2, 'member')
       ON CONFLICT (channel_id, user_id) DO NOTHING`,
      [channel.id, joinReq.user_id]
    );

    await client.query(
      `UPDATE channel_join_requests
       SET status = 'approved', reviewed_by = $1, reviewed_at = NOW()
       WHERE id = $2`,
      [reviewer.id, requestId]
    );
  });

  await createNotification({
    recipientId: joinReq.user_id,
    senderId: reviewer.id,
    type: 'channel_join_approved',
    channelId: channel.id,
  });

  const [members, onlineInfo, requests] = await Promise.all([
    listChannelMembers(channel.id),
    getChannelOnlineInfo(channel.id),
    listPendingJoinRequests(channel.id),
  ]);

  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });
  emitToChannel(channel.id, 'channel_requests_updated', { channelId: channel.id });
  emitToUser(joinReq.user_id, 'channel_request_resolved', {
    channelId: channel.id,
    status: 'approved',
  });

  res.status(200).json({
    message: 'Join request approved.',
    members,
    online_count: onlineInfo.online_count,
    joinRequests: requests,
  });
}

export async function rejectChannelJoinRequest(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  const reviewer = req.user!;
  const requestId = parsePositiveInt(req.params.requestId);

  if (!requestId) {
    res.status(400).json({ error: 'Invalid request ID.' });
    return;
  }

  const joinReq = await queryOne<{
    id: number;
    channel_id: number;
    user_id: number;
    status: string;
  }>(
    `SELECT id, channel_id, user_id, status
     FROM channel_join_requests
     WHERE id = $1 AND channel_id = $2`,
    [requestId, channel.id]
  );

  if (!joinReq) {
    res.status(404).json({ error: 'Join request not found.' });
    return;
  }

  if (joinReq.status !== 'pending') {
    res.status(400).json({ error: `Request is already ${joinReq.status}.` });
    return;
  }

  await query(
    `UPDATE channel_join_requests
     SET status = 'rejected', reviewed_by = $1, reviewed_at = NOW()
     WHERE id = $2`,
    [reviewer.id, requestId]
  );

  await createNotification({
    recipientId: joinReq.user_id,
    senderId: reviewer.id,
    type: 'channel_join_rejected',
    channelId: null,
  });

  const requests = await listPendingJoinRequests(channel.id);
  emitToChannel(channel.id, 'channel_requests_updated', { channelId: channel.id });
  emitToUser(joinReq.user_id, 'channel_request_resolved', {
    channelId: null,
    status: 'rejected',
  });

  res.status(200).json({
    message: 'Join request rejected.',
    joinRequests: requests,
  });
}

export async function changeChannelPassword(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  if (channel.visibility !== 'private') {
    res.status(400).json({ error: 'Only private channels have passwords.' });
    return;
  }

  const newPassword =
    typeof req.body.password === 'string'
      ? req.body.password
      : typeof req.body.new_password === 'string'
        ? req.body.new_password
        : '';

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({
      error: 'Channel password must be between 6 and 128 characters.',
    });
    return;
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await query(`UPDATE channels SET password_hash = $1 WHERE id = $2`, [newHash, channel.id]);

  const updated = await getChannelDTOForUser(channel.id, req.user!.id);
  emitToChannel(channel.id, 'channel_updated', { channel: updated });
  res.status(200).json({ message: 'Channel password updated.', channel: updated });
}

export async function regenerateChannelCode(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  if (channel.visibility !== 'private') {
    res.status(400).json({ error: 'Only private channels have a Channel Code.' });
    return;
  }

  const newCode = await generateUniqueChannelCode();
  await query(`UPDATE channels SET channel_code = $1 WHERE id = $2`, [newCode, channel.id]);

  const updated = await getChannelDTOForUser(channel.id, req.user!.id);
  emitToChannel(channel.id, 'channel_updated', { channel: updated });
  res.status(200).json({
    message: 'Channel code regenerated. The old code will no longer work.',
    channel_code: newCode,
    channel: updated,
  });
}

export async function leaveChannel(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channel = req.channel!;

  if (channel.owner_id === user.id) {
    res.status(400).json({ error: 'Channel owner cannot leave without deleting the channel.' });
    return;
  }

  await query(`DELETE FROM channel_members WHERE channel_id = $1 AND user_id = $2`, [
    channel.id,
    user.id,
  ]);

  evictUserFromChannelRoom(channel.id, user.id);

  const [members, onlineInfo] = await Promise.all([
    listChannelMembers(channel.id),
    getChannelOnlineInfo(channel.id),
  ]);
  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ message: 'Left channel.' });
}

export async function getChannelMembers(req: Request, res: Response): Promise<void> {
  const channelId = req.channel!.id;
  const [members, onlineInfo] = await Promise.all([
    listChannelMembers(channelId),
    getChannelOnlineInfo(channelId),
  ]);
  res.status(200).json({
    members,
    online_count: onlineInfo.online_count,
    online_user_ids: onlineInfo.online_user_ids,
  });
}

export async function removeChannelMember(req: Request, res: Response): Promise<void> {
  const channel = req.channel!;
  const targetUserId = parsePositiveInt(req.params.userId);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }

  if (targetUserId === channel.owner_id) {
    res.status(400).json({ error: 'Cannot remove the channel owner.' });
    return;
  }

  const removed = await withTransaction(async (client) => {
    const info = await client.query(
      `DELETE FROM channel_members WHERE channel_id = $1 AND user_id = $2`,
      [channel.id, targetUserId]
    );
    if ((info.rowCount ?? 0) === 0) return false;

    await client.query(
      `INSERT INTO channel_blocks (channel_id, user_id, blocked_by, reason)
       VALUES ($1, $2, $3, 'removed')
       ON CONFLICT (channel_id, user_id) DO NOTHING`,
      [channel.id, targetUserId, req.user!.id]
    );

    return true;
  });

  if (!removed) {
    res.status(404).json({ error: 'Member not found in this channel.' });
    return;
  }

  evictUserFromChannelRoom(channel.id, targetUserId);

  const [members, onlineInfo] = await Promise.all([
    listChannelMembers(channel.id),
    getChannelOnlineInfo(channel.id),
  ]);
  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ message: 'Member removed.', members, online_count: onlineInfo.online_count });
}

export async function getChannelOnlineStatus(req: Request, res: Response): Promise<void> {
  const onlineInfo = await getChannelOnlineInfo(req.channel!.id);
  res.status(200).json(onlineInfo);
}

export async function getChannelMessages(req: Request, res: Response): Promise<void> {
  const messages = await listChannelMessages(req.channel!.id);
  res.status(200).json({ messages });
}

export async function postChannelMessage(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channel = req.channel!;
  const content = sanitizeText(req.body.content);
  let mediaPath: string | null = null;

  if (req.file) {
    if (!verifyImageMagicBytesBuffer(req.file.buffer)) {
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    mediaPath = await uploadPrivateChannelMedia(
      req.file.buffer,
      req.file.originalname,
      channel.id
    );
  }

  if (!content && !mediaPath) {
    res.status(400).json({ error: 'Message text or an image is required.' });
    return;
  }

  if (content.length > 2000) {
    if (mediaPath) await deleteChannelMedia(channel.id, mediaPath);
    res.status(400).json({ error: 'Message cannot exceed 2000 characters.' });
    return;
  }

  const inserted = await queryOne<{ id: number }>(
    `INSERT INTO channel_messages (channel_id, user_id, content, media_path)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [channel.id, user.id, content, mediaPath]
  );

  const message = inserted ? await getChannelMessageById(inserted.id) : null;
  if (!message) {
    res.status(500).json({ error: 'Failed to load created message.' });
    return;
  }

  emitToChannel(channel.id, 'channel_message', { channelId: channel.id, message });
  res.status(201).json({ message });
}

export async function deleteChannelMessage(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const channel = req.channel!;
  const messageId = parsePositiveInt(req.params.messageId);

  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }

  const existing = await queryOne<{ id: number; user_id: number; media_path: string | null }>(
    `SELECT id, user_id, media_path FROM channel_messages WHERE id = $1 AND channel_id = $2`,
    [messageId, channel.id]
  );

  if (!existing) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const myRole = await getUserChannelRole(channel.id, user.id);
  if (existing.user_id !== user.id && myRole !== 'owner' && myRole !== 'admin') {
    res.status(403).json({ error: 'You can only delete your own messages.' });
    return;
  }

  await query(`DELETE FROM channel_messages WHERE id = $1`, [messageId]);
  await deleteChannelMedia(channel.id, existing.media_path);

  emitToChannel(channel.id, 'channel_message_deleted', {
    channelId: channel.id,
    messageId,
  });
  res.status(200).json({ message: 'Message deleted.' });
}

export async function serveChannelMedia(req: Request, res: Response): Promise<void> {
  const channelId = req.channel!.id;
  const filename = path.basename(String(req.params.filename || ''));
  if (!filename || filename === '.' || filename === '..') {
    res.status(400).json({ error: 'Invalid media filename.' });
    return;
  }

  const expectedMediaPath = `/api/channels/${channelId}/media/${filename}`;
  const messageRow = await queryOne<{ id: number }>(
    `SELECT id FROM channel_messages WHERE channel_id = $1 AND media_path = $2 LIMIT 1`,
    [channelId, expectedMediaPath]
  );

  if (!messageRow) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }

  const loaded = await loadChannelMedia(channelId, filename);
  if (!loaded) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }

  res.setHeader('Cache-Control', 'private, no-store');
  if (loaded.kind === 'local') {
    res.sendFile(loaded.filePath);
    return;
  }

  res.setHeader('Content-Type', loaded.contentType);
  res.send(loaded.buffer);
}
