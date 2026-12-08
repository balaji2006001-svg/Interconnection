import { Request, Response } from 'express';
import { db } from '../database/db';
import { listNotificationsForUser } from '../services/notificationService';
import { parsePositiveInt } from '../utils/validation';

export function getNotifications(req: Request, res: Response): void {
  const userId = req.user!.id;
  const notifications = listNotificationsForUser(userId, 60);
  const unreadRow = db
    .prepare(`SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = 0`)
    .get(userId) as { count: number };

  res.status(200).json({
    notifications,
    unreadCount: unreadRow.count,
  });
}

export function markNotificationRead(req: Request, res: Response): void {
  const notifId = parsePositiveInt(req.params.id);
  if (!notifId) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id, recipient_id FROM notifications WHERE id = ?`)
    .get(notifId) as { id: number; recipient_id: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }

  if (existing.recipient_id !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden.' });
    return;
  }

  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ?`).run(notifId);

  const unreadRow = db
    .prepare(`SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = 0`)
    .get(req.user!.id) as { count: number };

  res.status(200).json({ id: notifId, is_read: true, unreadCount: unreadRow.count });
}

export function markAllNotificationsRead(req: Request, res: Response): void {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND is_read = 0`).run(
    req.user!.id
  );
  res.status(200).json({ unreadCount: 0 });
}
