import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Request, Response } from 'express';
import { db } from '../database/db';
import { PRIVATE_CHANNEL_UPLOADS_DIR } from '../config/env';
import { deleteChannelMediaFile, verifyImageMagicBytes } from '../middleware/upload';
import {
  getChannelDTOForUser,
  getChannelMessageById,
  getChannelOnlineInfo,
  getRawChannelById,
  getUserChannelRole,
  listChannelInvites,
  listChannelMembers,
  listChannelMessages,
  listVisibleChannels,
} from '../services/channelService';
import { emitToAll, emitToChannel, evictUserFromChannelRoom } from '../socket/socketManager';
import { ChannelVisibility } from '../types';
import { parsePositiveInt, sanitizeText } from '../utils/validation';

export function getChannels(req: Request, res: Response): void {
  const viewerId = req.user!.id;
  const query = sanitizeText(req.query.q);
  const channels = listVisibleChannels(viewerId, query);
  res.status(200).json({ channels });
}

export function createChannel(req: Request, res: Response): void {
  const user = req.user!;
  const name = sanitizeText(req.body.name);
  const description = sanitizeText(req.body.description);
  const rawVisibility = sanitizeText(req.body.visibility).toLowerCase();
  const visibility: ChannelVisibility = rawVisibility === 'private' ? 'private' : 'public';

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

  const createTx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO channels (name, description, visibility, owner_id)
         VALUES (?, ?, ?, ?)`
      )
      .run(name, description, visibility, user.id);

    const channelId = Number(result.lastInsertRowid);
    db.prepare(
      `INSERT INTO channel_members (channel_id, user_id, role)
       VALUES (?, ?, 'owner')`
    ).run(channelId, user.id);

    return channelId;
  });

  const channelId = createTx();
  const channel = getChannelDTOForUser(channelId, user.id);

  // Only broadcast public channels globally; private channels are never broadcast globally
  if (visibility === 'public' && channel) {
    emitToAll('public_channel_created', { channel: { ...channel, is_member: false, my_role: null } });
  }

  res.status(201).json({ channel });
}

export function getChannelDetails(req: Request, res: Response): void {
  const user = req.user!;
  const channelId = req.channel!.id;

  const channel = getChannelDTOForUser(channelId, user.id);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const members = listChannelMembers(channelId);
  const onlineInfo = getChannelOnlineInfo(channelId);
  const messages = listChannelMessages(channelId);
  const invites = req.channelRole === 'owner' ? listChannelInvites(channelId) : [];

  res.status(200).json({
    channel,
    members,
    online_count: onlineInfo.online_count,
    online_user_ids: onlineInfo.online_user_ids,
    messages,
    invites,
  });
}

export function updateChannel(req: Request, res: Response): void {
  const channel = req.channel!;
  const name =
    req.body.name !== undefined ? sanitizeText(req.body.name) : channel.name;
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

  db.prepare(
    `UPDATE channels SET name = ?, description = ?, visibility = ? WHERE id = ?`
  ).run(name, description, rawVisibility, channel.id);

  const updated = getChannelDTOForUser(channel.id, req.user!.id);
  emitToChannel(channel.id, 'channel_updated', { channel: updated });
  res.status(200).json({ channel: updated });
}

export function deleteChannel(req: Request, res: Response): void {
  const channelId = req.channel!.id;
  db.prepare(`DELETE FROM channels WHERE id = ?`).run(channelId);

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

export function joinPublicChannel(req: Request, res: Response): void {
  const user = req.user!;
  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = getRawChannelById(channelId);
  if (!channel || channel.visibility === 'private') {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  db.prepare(
    `INSERT OR IGNORE INTO channel_members (channel_id, user_id, role)
     VALUES (?, ?, 'member')`
  ).run(channelId, user.id);

  const dto = getChannelDTOForUser(channelId, user.id);
  const members = listChannelMembers(channelId);
  const onlineInfo = getChannelOnlineInfo(channelId);

  emitToChannel(channelId, 'channel_members_updated', {
    channelId,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ channel: dto, members });
}

export function joinChannelByInvite(req: Request, res: Response): void {
  const user = req.user!;
  const token = sanitizeText(req.params.token);
  if (!token) {
    res.status(400).json({ error: 'Invite token is required.' });
    return;
  }

  const invite = db
    .prepare(
      `SELECT id, channel_id, expires_at, revoked
       FROM channel_invites
       WHERE token = ?`
    )
    .get(token) as
    | { id: number; channel_id: number; expires_at: string | null; revoked: number }
    | undefined;

  if (!invite || invite.revoked) {
    res.status(404).json({ error: 'This invite link is invalid or has been revoked.' });
    return;
  }

  if (invite.expires_at && new Date(invite.expires_at).getTime() <= Date.now()) {
    res.status(410).json({ error: 'This invite link has expired.' });
    return;
  }

  const channel = getRawChannelById(invite.channel_id);
  if (!channel) {
    res.status(404).json({ error: 'Channel no longer exists.' });
    return;
  }

  db.prepare(
    `INSERT OR IGNORE INTO channel_members (channel_id, user_id, role)
     VALUES (?, ?, 'member')`
  ).run(channel.id, user.id);

  const dto = getChannelDTOForUser(channel.id, user.id);
  const members = listChannelMembers(channel.id);
  const onlineInfo = getChannelOnlineInfo(channel.id);

  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ channel: dto });
}

export function leaveChannel(req: Request, res: Response): void {
  const user = req.user!;
  const channel = req.channel!;

  if (channel.owner_id === user.id) {
    res.status(400).json({ error: 'Channel owner cannot leave without deleting the channel.' });
    return;
  }

  db.prepare(`DELETE FROM channel_members WHERE channel_id = ? AND user_id = ?`).run(
    channel.id,
    user.id
  );

  evictUserFromChannelRoom(channel.id, user.id);

  const members = listChannelMembers(channel.id);
  const onlineInfo = getChannelOnlineInfo(channel.id);
  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ message: 'Left channel.' });
}

export function getChannelMembers(req: Request, res: Response): void {
  const channelId = req.channel!.id;
  const members = listChannelMembers(channelId);
  const onlineInfo = getChannelOnlineInfo(channelId);
  res.status(200).json({
    members,
    online_count: onlineInfo.online_count,
    online_user_ids: onlineInfo.online_user_ids,
  });
}

export function removeChannelMember(req: Request, res: Response): void {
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

  const info = db
    .prepare(`DELETE FROM channel_members WHERE channel_id = ? AND user_id = ?`)
    .run(channel.id, targetUserId);

  if (info.changes === 0) {
    res.status(404).json({ error: 'Member not found in this channel.' });
    return;
  }

  evictUserFromChannelRoom(channel.id, targetUserId);

  const members = listChannelMembers(channel.id);
  const onlineInfo = getChannelOnlineInfo(channel.id);
  emitToChannel(channel.id, 'channel_members_updated', {
    channelId: channel.id,
    members,
    online_count: onlineInfo.online_count,
  });

  res.status(200).json({ message: 'Member removed.', members, online_count: onlineInfo.online_count });
}

export function getChannelOnlineStatus(req: Request, res: Response): void {
  const onlineInfo = getChannelOnlineInfo(req.channel!.id);
  res.status(200).json(onlineInfo);
}

export function getChannelMessages(req: Request, res: Response): void {
  const messages = listChannelMessages(req.channel!.id);
  res.status(200).json({ messages });
}

export function postChannelMessage(req: Request, res: Response): void {
  const user = req.user!;
  const channel = req.channel!;
  const content = sanitizeText(req.body.content);
  let mediaPath: string | null = null;

  if (req.file) {
    if (!verifyImageMagicBytes(req.file.path)) {
      deleteChannelMediaFile(channel.id, req.file.filename);
      res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WEBP image.' });
      return;
    }
    mediaPath = `/api/channels/${channel.id}/media/${req.file.filename}`;
  }

  if (!content && !mediaPath) {
    res.status(400).json({ error: 'Message text or an image is required.' });
    return;
  }

  if (content.length > 2000) {
    if (mediaPath) deleteChannelMediaFile(channel.id, mediaPath);
    res.status(400).json({ error: 'Message cannot exceed 2000 characters.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO channel_messages (channel_id, user_id, content, media_path)
       VALUES (?, ?, ?, ?)`
    )
    .run(channel.id, user.id, content, mediaPath);

  const message = getChannelMessageById(Number(result.lastInsertRowid));
  if (!message) {
    res.status(500).json({ error: 'Failed to load created message.' });
    return;
  }

  emitToChannel(channel.id, 'channel_message', { channelId: channel.id, message });
  res.status(201).json({ message });
}

export function deleteChannelMessage(req: Request, res: Response): void {
  const user = req.user!;
  const channel = req.channel!;
  const messageId = parsePositiveInt(req.params.messageId);

  if (!messageId) {
    res.status(400).json({ error: 'Invalid message ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id, user_id, media_path FROM channel_messages WHERE id = ? AND channel_id = ?`)
    .get(messageId, channel.id) as
    | { id: number; user_id: number; media_path: string | null }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Message not found.' });
    return;
  }

  const myRole = getUserChannelRole(channel.id, user.id);
  if (existing.user_id !== user.id && myRole !== 'owner') {
    res.status(403).json({ error: 'You can only delete your own messages.' });
    return;
  }

  db.prepare(`DELETE FROM channel_messages WHERE id = ?`).run(messageId);
  deleteChannelMediaFile(channel.id, existing.media_path);

  emitToChannel(channel.id, 'channel_message_deleted', {
    channelId: channel.id,
    messageId,
  });
  res.status(200).json({ message: 'Message deleted.' });
}

export function getChannelInvites(req: Request, res: Response): void {
  const invites = listChannelInvites(req.channel!.id);
  res.status(200).json({ invites });
}

export function createChannelInvite(req: Request, res: Response): void {
  const channel = req.channel!;
  const token = crypto.randomBytes(16).toString('hex');

  const result = db
    .prepare(
      `INSERT INTO channel_invites (channel_id, token, created_by)
       VALUES (?, ?, ?)`
    )
    .run(channel.id, token, req.user!.id);

  const invite = db
    .prepare(
      `SELECT id, channel_id, token, expires_at, revoked, created_at
       FROM channel_invites WHERE id = ?`
    )
    .get(result.lastInsertRowid) as {
      id: number;
      channel_id: number;
      token: string;
      expires_at: string | null;
      revoked: number;
      created_at: string;
    };

  res.status(201).json({
    invite: {
      ...invite,
      revoked: Boolean(invite.revoked),
    },
  });
}

export function revokeChannelInvite(req: Request, res: Response): void {
  const channel = req.channel!;
  const inviteId = parsePositiveInt(req.params.inviteId);
  if (!inviteId) {
    res.status(400).json({ error: 'Invalid invite ID.' });
    return;
  }

  const info = db
    .prepare(`UPDATE channel_invites SET revoked = 1 WHERE id = ? AND channel_id = ?`)
    .run(inviteId, channel.id);

  if (info.changes === 0) {
    res.status(404).json({ error: 'Invite not found.' });
    return;
  }

  res.status(200).json({ message: 'Invite revoked.' });
}

export function serveChannelMedia(req: Request, res: Response): void {
  const channelId = req.channel!.id;
  const filename = path.basename(String(req.params.filename || ''));
  if (!filename || filename === '.' || filename === '..') {
    res.status(400).json({ error: 'Invalid media filename.' });
    return;
  }

  const channelDir = path.join(PRIVATE_CHANNEL_UPLOADS_DIR, String(channelId));
  const fullPath = path.join(channelDir, filename);

  if (!fullPath.startsWith(channelDir + path.sep) || !fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }

  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(fullPath);
}
