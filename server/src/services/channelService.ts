import { queryAll, queryOne } from '../database/db';
import { getOnlineUserIds } from '../socket/socketManager';
import { ChannelMemberRole, ChannelRecord, ChannelVisibility } from '../types';

export interface ChannelDTO {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  channel_code: string | null;
  has_password: boolean;
  owner_id: number;
  created_at: string;
  members_count: number;
  online_count: number;
  pending_requests_count: number;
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

export interface ChannelJoinRequestDTO {
  id: number;
  channel_id: number;
  user_id: number;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
  reviewed_at: string | null;
  user: {
    id: number;
    full_name: string;
    username: string;
    profile_image: string | null;
  };
}

export interface MyJoinRequestDTO {
  id: number;
  channel_id: number | null;
  channel_name: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  created_at: string;
  reviewed_at: string | null;
}

interface ChannelQueryRow {
  id: number;
  name: string;
  description: string;
  visibility: ChannelVisibility;
  channel_code: string | null;
  has_password: boolean;
  owner_id: number;
  created_at: string;
  owner_full_name: string;
  owner_username: string;
  owner_profile_image: string | null;
  members_count: number;
  pending_requests_count: number;
  my_role: ChannelMemberRole | null;
}

async function getOnlineMemberCountMap(): Promise<Map<number, number>> {
  const onlineIds = getOnlineUserIds();
  const map = new Map<number, number>();
  if (onlineIds.length === 0) return map;

  const rows = await queryAll<{ channel_id: number; online_count: number }>(
    `SELECT channel_id, COUNT(DISTINCT user_id)::int AS online_count
     FROM channel_members
     WHERE user_id = ANY($1::int[])
     GROUP BY channel_id`,
    [onlineIds]
  );

  for (const row of rows) {
    map.set(row.channel_id, Number(row.online_count));
  }
  return map;
}

function mapChannelRow(row: ChannelQueryRow, onlineMap: Map<number, number>): ChannelDTO {
  const canManage = row.my_role === 'owner' || row.my_role === 'admin';
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    channel_code: canManage ? row.channel_code : null,
    has_password: Boolean(row.has_password),
    owner_id: row.owner_id,
    created_at: row.created_at,
    members_count: Number(row.members_count),
    online_count: onlineMap.get(row.id) ?? 0,
    pending_requests_count: canManage ? Number(row.pending_requests_count) : 0,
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

export async function getRawChannelById(channelId: number): Promise<ChannelRecord | null> {
  return queryOne<ChannelRecord>(
    `SELECT id, name, description, visibility, channel_code, password_hash, owner_id, created_at
     FROM channels WHERE id = $1`,
    [channelId]
  );
}

export async function getUserChannelRole(
  channelId: number,
  userId: number
): Promise<ChannelMemberRole | null> {
  const row = await queryOne<{ role: ChannelMemberRole }>(
    `SELECT role FROM channel_members WHERE channel_id = $1 AND user_id = $2`,
    [channelId, userId]
  );
  return row?.role ?? null;
}

export async function listVisibleChannels(viewerId: number, queryText = ''): Promise<ChannelDTO[]> {
  const onlineMap = await getOnlineMemberCountMap();
  const baseSelect = `
    SELECT
      c.id, c.name, c.description, c.visibility, c.channel_code,
      (c.password_hash IS NOT NULL AND c.password_hash != '') AS has_password,
      c.owner_id, c.created_at,
      u.full_name AS owner_full_name,
      u.username AS owner_username,
      u.profile_image AS owner_profile_image,
      (SELECT COUNT(*)::int FROM channel_members cm WHERE cm.channel_id = c.id) AS members_count,
      (SELECT COUNT(*)::int FROM channel_join_requests jr WHERE jr.channel_id = c.id AND jr.status = 'pending') AS pending_requests_count,
      (SELECT cm2.role FROM channel_members cm2 WHERE cm2.channel_id = c.id AND cm2.user_id = $1) AS my_role
    FROM channels c
    JOIN users u ON u.id = c.owner_id
    WHERE (
      c.visibility = 'public'
      OR EXISTS (
        SELECT 1 FROM channel_members cm3
        WHERE cm3.channel_id = c.id AND cm3.user_id = $1
      )
    )
  `;

  let rows: ChannelQueryRow[];
  if (queryText.trim()) {
    const pattern = `%${queryText.trim()}%`;
    rows = await queryAll<ChannelQueryRow>(
      `${baseSelect}
       AND (c.name ILIKE $2 OR c.description ILIKE $2)
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 100`,
      [viewerId, pattern]
    );
  } else {
    rows = await queryAll<ChannelQueryRow>(
      `${baseSelect}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT 100`,
      [viewerId]
    );
  }

  return rows.map((r) => mapChannelRow(r, onlineMap));
}

export async function getChannelDTOForUser(
  channelId: number,
  viewerId: number
): Promise<ChannelDTO | null> {
  const row = await queryOne<ChannelQueryRow>(
    `SELECT
      c.id, c.name, c.description, c.visibility, c.channel_code,
      (c.password_hash IS NOT NULL AND c.password_hash != '') AS has_password,
      c.owner_id, c.created_at,
      u.full_name AS owner_full_name,
      u.username AS owner_username,
      u.profile_image AS owner_profile_image,
      (SELECT COUNT(*)::int FROM channel_members cm WHERE cm.channel_id = c.id) AS members_count,
      (SELECT COUNT(*)::int FROM channel_join_requests jr WHERE jr.channel_id = c.id AND jr.status = 'pending') AS pending_requests_count,
      (SELECT cm2.role FROM channel_members cm2 WHERE cm2.channel_id = c.id AND cm2.user_id = $1) AS my_role
    FROM channels c
    JOIN users u ON u.id = c.owner_id
    WHERE c.id = $2
      AND (
        c.visibility = 'public'
        OR EXISTS (
          SELECT 1 FROM channel_members cm3
          WHERE cm3.channel_id = c.id AND cm3.user_id = $1
        )
      )`,
    [viewerId, channelId]
  );

  if (!row) return null;
  const onlineMap = await getOnlineMemberCountMap();
  return mapChannelRow(row, onlineMap);
}

export async function listChannelMembers(channelId: number): Promise<ChannelMemberDTO[]> {
  const onlineSet = new Set(getOnlineUserIds());
  const rows = await queryAll<{
    user_id: number;
    role: ChannelMemberRole;
    joined_at: string;
    full_name: string;
    username: string;
    profile_image: string | null;
  }>(
    `SELECT
      cm.user_id, cm.role, cm.joined_at,
      u.full_name, u.username, u.profile_image
    FROM channel_members cm
    JOIN users u ON u.id = cm.user_id
    WHERE cm.channel_id = $1
    ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.full_name ASC`,
    [channelId]
  );

  return rows.map((row) => ({
    ...row,
    is_online: onlineSet.has(row.user_id),
  }));
}

export async function getChannelOnlineInfo(channelId: number): Promise<{
  online_count: number;
  online_user_ids: number[];
}> {
  const onlineSet = new Set(getOnlineUserIds());
  if (onlineSet.size === 0) {
    return { online_count: 0, online_user_ids: [] };
  }

  const memberRows = await queryAll<{ user_id: number }>(
    `SELECT user_id FROM channel_members WHERE channel_id = $1`,
    [channelId]
  );

  const onlineUserIds = memberRows.map((r) => r.user_id).filter((id) => onlineSet.has(id));

  return {
    online_count: onlineUserIds.length,
    online_user_ids: onlineUserIds,
  };
}

export async function listChannelMessages(
  channelId: number,
  limit = 100
): Promise<ChannelMessageDTO[]> {
  const rows = await queryAll<{
    id: number;
    channel_id: number;
    user_id: number;
    content: string;
    media_path: string | null;
    created_at: string;
    author_full_name: string;
    author_username: string;
    author_profile_image: string | null;
  }>(
    `SELECT
      m.id, m.channel_id, m.user_id, m.content, m.media_path, m.created_at,
      u.full_name AS author_full_name,
      u.username AS author_username,
      u.profile_image AS author_profile_image
    FROM channel_messages m
    JOIN users u ON u.id = m.user_id
    WHERE m.channel_id = $1
    ORDER BY m.created_at ASC, m.id ASC
    LIMIT $2`,
    [channelId, limit]
  );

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

export async function getChannelMessageById(messageId: number): Promise<ChannelMessageDTO | null> {
  const row = await queryOne<{
    id: number;
    channel_id: number;
    user_id: number;
    content: string;
    media_path: string | null;
    created_at: string;
    author_full_name: string;
    author_username: string;
    author_profile_image: string | null;
  }>(
    `SELECT
      m.id, m.channel_id, m.user_id, m.content, m.media_path, m.created_at,
      u.full_name AS author_full_name,
      u.username AS author_username,
      u.profile_image AS author_profile_image
    FROM channel_messages m
    JOIN users u ON u.id = m.user_id
    WHERE m.id = $1`,
    [messageId]
  );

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

export async function listPendingJoinRequests(channelId: number): Promise<ChannelJoinRequestDTO[]> {
  const rows = await queryAll<{
    id: number;
    channel_id: number;
    user_id: number;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled';
    created_at: string;
    reviewed_at: string | null;
    full_name: string;
    username: string;
    profile_image: string | null;
  }>(
    `SELECT
      jr.id, jr.channel_id, jr.user_id, jr.status, jr.created_at, jr.reviewed_at,
      u.full_name, u.username, u.profile_image
    FROM channel_join_requests jr
    JOIN users u ON u.id = jr.user_id
    WHERE jr.channel_id = $1 AND jr.status = 'pending'
    ORDER BY jr.created_at ASC, jr.id ASC`,
    [channelId]
  );

  return rows.map((row) => ({
    id: row.id,
    channel_id: row.channel_id,
    user_id: row.user_id,
    status: row.status,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at,
    user: {
      id: row.user_id,
      full_name: row.full_name,
      username: row.username,
      profile_image: row.profile_image,
    },
  }));
}

export async function listUserJoinRequests(userId: number): Promise<MyJoinRequestDTO[]> {
  const rows = await queryAll<{
    id: number;
    channel_id: number;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled';
    created_at: string;
    reviewed_at: string | null;
    channel_name: string;
  }>(
    `SELECT
      jr.id, jr.channel_id, jr.status, jr.created_at, jr.reviewed_at,
      c.name AS channel_name
    FROM channel_join_requests jr
    JOIN channels c ON c.id = jr.channel_id
    WHERE jr.user_id = $1 AND jr.status IN ('pending', 'rejected')
    ORDER BY jr.created_at DESC, jr.id DESC
    LIMIT 25`,
    [userId]
  );

  return rows.map((row) => ({
    id: row.id,
    channel_id: row.status === 'approved' ? row.channel_id : null,
    channel_name: row.status === 'approved' ? row.channel_name : null,
    status: row.status,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at,
  }));
}

export async function getChannelAdminUserIds(channelId: number): Promise<number[]> {
  const rows = await queryAll<{ user_id: number }>(
    `SELECT user_id FROM channel_members
     WHERE channel_id = $1 AND role IN ('owner', 'admin')`,
    [channelId]
  );
  return rows.map((r) => r.user_id);
}
