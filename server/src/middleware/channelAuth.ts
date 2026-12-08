import { NextFunction, Request, Response } from 'express';
import { getRawChannelById, getUserChannelRole } from '../services/channelService';
import { parsePositiveInt } from '../utils/validation';

/**
 * Enforces read privacy on channel routes.
 * For private channels, non-members receive 404 with zero metadata so guessing IDs
 * cannot reveal whether a private channel exists.
 */
export function requireChannelReadAccess(req: Request, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = getRawChannelById(channelId);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const role = getUserChannelRole(channelId, user.id);
  if (channel.visibility === 'private' && !role) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  req.channel = channel;
  req.channelRole = role;
  next();
}

/**
 * Enforces membership for write operations (posting messages, uploading channel media).
 */
export function requireChannelMember(req: Request, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = getRawChannelById(channelId);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const role = getUserChannelRole(channelId, user.id);
  if (!role) {
    if (channel.visibility === 'private') {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    res.status(403).json({ error: 'Join this channel first to participate.' });
    return;
  }

  req.channel = channel;
  req.channelRole = role;
  next();
}

/**
 * Enforces channel owner or admin privileges (reviewing join requests).
 */
export function requireChannelOwnerOrAdmin(req: Request, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = getRawChannelById(channelId);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const role = getUserChannelRole(channelId, user.id);
  if (channel.visibility === 'private' && !role) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  if (role !== 'owner' && role !== 'admin') {
    res.status(403).json({ error: 'Only channel owners or admins can perform this action.' });
    return;
  }

  req.channel = channel;
  req.channelRole = role;
  next();
}

/**
 * Enforces channel owner privileges (removing members, changing password, regenerating code, deleting channel).
 */
export function requireChannelOwner(req: Request, res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const channelId = parsePositiveInt(req.params.id);
  if (!channelId) {
    res.status(400).json({ error: 'Invalid channel ID.' });
    return;
  }

  const channel = getRawChannelById(channelId);
  if (!channel) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  const role = getUserChannelRole(channelId, user.id);
  if (channel.visibility === 'private' && !role) {
    res.status(404).json({ error: 'Channel not found.' });
    return;
  }

  if (channel.owner_id !== user.id || role !== 'owner') {
    res.status(403).json({ error: 'Only the channel owner can perform this action.' });
    return;
  }

  req.channel = channel;
  req.channelRole = role;
  next();
}
