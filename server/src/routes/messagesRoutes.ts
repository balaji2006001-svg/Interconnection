import { Router } from 'express';
import {
  deleteDirectMessage,
  getConversations,
  getConversationThread,
  getUnreadMessagesCount,
  markThreadAsRead,
  sendDirectMessage,
} from '../controllers/messagesController';
import { requireAuth } from '../middleware/auth';
import { dmRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.use(requireAuth);

router.get('/conversations', getConversations);
router.get('/unread-count', getUnreadMessagesCount);
router.get('/:userId', getConversationThread);
router.post('/:userId', dmRateLimiter, sendDirectMessage);
router.post('/:userId/read', markThreadAsRead);
router.delete('/item/:messageId', dmRateLimiter, deleteDirectMessage);

export default router;
