import { Request, Response } from 'express';
import { query, queryOne } from '../database/db';
import { listNotificationsForUser } from '../services/notificationService';
import { parsePositiveInt } from '../utils/validation';

export async function getNotifications(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const notifications = await listNotificationsForUser(userId, 60);
  const unreadRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE`,
    [userId]
  );

  res.status(200).json({
    notifications,
    unreadCount: unreadRow?.count ?? 0,
  });
}

export async function markNotificationRead(req: Request, res: Response): Promise<void> {
  const notifId = parsePositiveInt(req.params.id);
  if (!notifId) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }

  const existing = await queryOne<{ id: number; recipient_id: number }>(
    `SELECT id, recipient_id FROM notifications WHERE id = $1`,
    [notifId]
  );

  if (!existing) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }

  if (existing.recipient_id !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  await query(`UPDATE notifications SET is_read = TRUE WHERE id = $1`, [notifId]);

  const unreadRow = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM notifications WHERE recipient_id = $1 AND is_read = FALSE`,
    [req.user!.id]
  );

  res.status(200).json({ id: notifId, is_read: true, unreadCount: unreadRow?.count ?? 0 });
}

export async function markAllNotificationsRead(req: Request, res: Response): Promise<void> {
  await query(
    `UPDATE notifications SET is_read = TRUE WHERE recipient_id = $1 AND is_read = FALSE`,
    [req.user!.id]
  );
  res.status(200).json({ unreadCount: 0 });
}
