import { db } from '../database/db';
import { getOnlineUserIds } from '../socket/socketManager';
import { ChannelMemberRole, ChannelRecord, ChannelVisibility } from '../types';

export interface ChannelDTO {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  owner_id: number;
  created_at: string;
  members_count: number;
  online_count: number;
  is_member: boolean;
  my_role: ChannelMemberRole | null;
  owner: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
  };
}

export interface ChannelMemberDTO {
  user_id: number;
  full_name: string;
  username: string;
  profile_image: string | null;
  role: ChannelMemberRole;
  joined_at: string;
  is_online: boolean;
}

export interface ChannelMessageDTO {
  id: number;
  channel_id: number;
  user_id: number;
  content: string;
  media_path: string | null;
  created_at: string;
  author: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
  };
}

export interface ChannelInviteDTO {
  id: number;
  channel_id: number;
  token: string;
  expires_at: string | null;
  revoked: boolean;
  created_at: string;
}

interface ChannelQueryRow {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  owner_id: number;
  created_at: string;
  owner_full_name: string;
  owner_username: string;
  owner_profile_image: string | null;
  members_count: number;
  my_role: ChannelMemberRole | null;
}

function getOnlineMemberCountMap(): Map<number, number> {
  const onlineIds = getOnlineUserIds();
  const map = new Map<number, number>();
  if (onlineIds.length === 0) return map;

  const placeholders = onlineIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT channel_id, COUNT(DISTINCT user_id) AS online_count
       FROM channel_members
       WHERE user_id IN (${placeholders})
       GROUP BY channel_id`
    )
    .all(...onlineIds) as Array<{ channel_id: number; online_count: number }>;

  for (const row of rows) {
    map.set(row.channel_id, row.online_count);
  }
  return map;
}

function mapChannelRow(row: ChannelQueryRow, onlineMap: Map<number, number>): ChannelDTO {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    owner_id: row.owner_id,
    created_at: row.created_at,
    members_count: row.members_count,
    online_count: onlineMap.get(row.id) ?? 0,
    is_member: Boolean(row.my_role),
    my_role: row.my_role,
    owner: {
      id: row.owner_id,
      full_name: row.owner_full_name,
      username: row.owner_username,
      profile_image: row.owner_profile_image,
    },
  };
}

export function getRawChannelById(channelId: number): ChannelRecord | null {
  const row = db
    .prepare(
      `SELECT id, name, description, visibility, owner_id, created_at
       FROM channels WHERE id = ?`
    )
    .get(channelId) as ChannelRecord | undefined;
  return row ?? null;
}

export function getUserChannelRole(channelId: number, userId: number): ChannelMemberRole | null {
  const row = db
    .prepare(`SELECT role FROM channel_members WHERE channel_id = ? AND user_id = ?`)
    .get(channelId, userId) as { role: ChannelMemberRole } | undefined;
  return row?.role ?? null;
}

export function canUserAccessChannel(channelId: number, userId: number): boolean {
  const channel = getRawChannelById(channelId);
  if (!channel) return false;
  if (channel.visibility === 'public') return true;
  return getUserChannelRole(channelId, userId) !== null;
}

export function listVisibleChannels(viewerId: number, query = ''): ChannelDTO[] {
  const onlineMap = getOnlineMemberCountMap();
  const baseSelect = `
    SELECT
      c.id, c.name, c.description, c.visibility, c.owner_id, c.created_at,
      u.full_name AS owner_full_name,
      u.username AS owner_username,
      u.profile_image AS owner_profile_image,
      (SELECT COUNT(*) FROM channel_members cm WHERE cm.channel_id = c.id) AS members_count,
      (SELECT cm2.role FROM channel_members cm2 WHERE cm2.channel_id = c.id AND cm2.user_id = ?) AS my_role
    FROM channels c
    JOIN users u ON u.id = c.owner_id
    WHERE (
      c.visibility = 'public'
      OR EXISTS (
        SELECT 1 FROM channel_members cm3
        WHERE cm3.channel_id = c.id AND cm3.user_id = ?
      )
    )
  `;

  let rows: ChannelQueryRow[];
  if (query.trim()) {
    const pattern = `%${query.trim()}%`;
    rows = db
      .prepare(
        `${baseSelect}
         AND (c.name LIKE ? COLLATE NOCASE OR c.description LIKE ? COLLATE NOCASE)
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 100`
      )
      .all(viewerId, viewerId, pattern, pattern) as ChannelQueryRow[];
  } else {
    rows = db
      .prepare(
        `${baseSelect}
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 100`
      )
      .all(viewerId, viewerId) as ChannelQueryRow[];
  }

  return rows.map((r) => mapChannelRow(r, onlineMap));
}

export function getChannelDTOForUser(channelId: number, viewerId: number): ChannelDTO | null {
  const row = db
    .prepare(
      `SELECT
        c.id, c.name, c.description, c.visibility, c.owner_id, c.created_at,
        u.full_name AS owner_full_name,
        u.username AS owner_username,
        u.profile_image AS owner_profile_image,
        (SELECT COUNT(*) FROM channel_members cm WHERE cm.channel_id = c.id) AS members_count,
        (SELECT cm2.role FROM channel_members cm2 WHERE cm2.channel_id = c.id AND cm2.user_id = ?) AS my_role
      FROM channels c
      JOIN users u ON u.id = c.owner_id
      WHERE c.id = ?
        AND (
          c.visibility = 'public'
          OR EXISTS (
            SELECT 1 FROM channel_members cm3
            WHERE cm3.channel_id = c.id AND cm3.user_id = ?
          )
        )`
    )
    .get(viewerId, channelId, viewerId) as ChannelQueryRow | undefined;

  if (!row) return null;
  const onlineMap = getOnlineMemberCountMap();
  return mapChannelRow(row, onlineMap);
}

export function listChannelMembers(channelId: number): ChannelMemberDTO[] {
  const onlineSet = new Set(getOnlineUserIds());
  const rows = db
    .prepare(
      `SELECT
        cm.user_id, cm.role, cm.joined_at,
        u.full_name, u.username, u.profile_image
      FROM channel_members cm
      JOIN users u ON u.id = cm.user_id
      WHERE cm.channel_id = ?
      ORDER BY CASE WHEN cm.role = 'owner' THEN 0 ELSE 1 END, u.full_name ASC`
    )
    .all(channelId) as Array<{
      user_id: number;
      role: ChannelMemberRole;
      joined_at: string;
      full_name: string;
      username: string;
      profile_image: string | null;
    }>;

  return rows.map((row) => ({
    ...row,
    is_online: onlineSet.has(row.user_id),
  }));
}

export function getChannelOnlineInfo(channelId: number): {
  online_count: number;
  online_user_ids: number[];
} {
  const onlineSet = new Set(getOnlineUserIds());
  if (onlineSet.size === 0) {
    return { online_count: 0, online_user_ids: [] };
  }

  const memberRows = db
    .prepare(`SELECT user_id FROM channel_members WHERE channel_id = ?`)
    .all(channelId) as Array<{ user_id: number }>;

  const onlineUserIds = memberRows
    .map((r) => r.user_id)
    .filter((id) => onlineSet.has(id));

  return {
    online_count: onlineUserIds.length,
    online_user_ids: onlineUserIds,
  };
}

export function listChannelMessages(channelId: number, limit = 100): ChannelMessageDTO[] {
  const rows = db
    .prepare(
      `SELECT
        m.id, m.channel_id, m.user_id, m.content, m.media_path, m.created_at,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.profile_image AS author_profile_image
      FROM channel_messages m
      JOIN users u ON u.id = m.user_id
      WHERE m.channel_id = ?
      ORDER BY m.created_at ASC, m.id ASC
      LIMIT ?`
    )
    .all(channelId, limit) as Array<{
      id: number;
      channel_id: number;
      user_id: number;
      content: string;
      media_path: string | null;
      created_at: string;
      author_full_name: string;
      author_username: string;
      author_profile_image: string | null;
    }>;

  return rows.map((row) => ({
    id: row.id,
    channel_id: row.channel_id,
    user_id: row.user_id,
    content: row.content,
    media_path: row.media_path,
    created_at: row.created_at,
    author: {
      id: row.user_id,
      full_name: row.author_full_name,
      username: row.author_username,
      profile_image: row.author_profile_image,
    },
  }));
}

export function getChannelMessageById(messageId: number): ChannelMessageDTO | null {
  const row = db
    .prepare(
      `SELECT
        m.id, m.channel_id, m.user_id, m.content, m.media_path, m.created_at,
        u.full_name AS author_full_name,
        u.username AS author_username,
        u.profile_image AS author_profile_image
      FROM channel_messages m
      JOIN users u ON u.id = m.user_id
      WHERE m.id = ?`
    )
    .get(messageId) as
    | {
        id: number;
        channel_id: number;
        user_id: number;
        content: string;
        media_path: string | null;
        created_at: string;
        author_full_name: string;
        author_username: string;
        author_profile_image: string | null;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    channel_id: row.channel_id,
    user_id: row.user_id,
    content: row.content,
    media_path: row.media_path,
    created_at: row.created_at,
    author: {
      id: row.user_id,
      full_name: row.author_full_name,
      username: row.author_username,
      profile_image: row.author_profile_image,
    },
  };
}

export function listChannelInvites(channelId: number): ChannelInviteDTO[] {
  const rows = db
    .prepare(
      `SELECT id, channel_id, token, expires_at, revoked, created_at
       FROM channel_invites
       WHERE channel_id = ? AND revoked = 0
       ORDER BY created_at DESC, id DESC`
    )
    .all(channelId) as Array<{
      id: number;
      channel_id: number;
      token: string;
      expires_at: string | null;
      revoked: number;
      created_at: string;
    }>;

  return rows.map((row) => ({
    ...row,
    revoked: Boolean(row.revoked),
  }));
}
