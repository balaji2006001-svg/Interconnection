import { Router } from 'express';
import {
  createChannel,
  createChannelInvite,
  deleteChannel,
  deleteChannelMessage,
  getChannelDetails,
  getChannelInvites,
  getChannelMembers,
  getChannelMessages,
  getChannelOnlineStatus,
  getChannels,
  joinChannelByInvite,
  joinPublicChannel,
  leaveChannel,
  postChannelMessage,
  removeChannelMember,
  revokeChannelInvite,
  serveChannelMedia,
  updateChannel,
} from '../controllers/channelsController';
import { requireAuth } from '../middleware/auth';
import {
  requireChannelMember,
  requireChannelOwner,
  requireChannelReadAccess,
} from '../middleware/channelAuth';
import { writeRateLimiter } from '../middleware/rateLimit';
import { uploadChannelMedia } from '../middleware/upload';

const router = Router();

router.use(requireAuth);

router.get('/', getChannels);
router.post('/', writeRateLimiter, createChannel);
router.post('/join/:token', writeRateLimiter, joinChannelByInvite);

router.get('/:id', requireChannelReadAccess, getChannelDetails);
router.put('/:id', writeRateLimiter, requireChannelOwner, updateChannel);
router.delete('/:id', writeRateLimiter, requireChannelOwner, deleteChannel);

router.post('/:id/join', writeRateLimiter, joinPublicChannel);
router.post('/:id/leave', writeRateLimiter, requireChannelMember, leaveChannel);

router.get('/:id/members', requireChannelReadAccess, getChannelMembers);
router.delete('/:id/members/:userId', writeRateLimiter, requireChannelOwner, removeChannelMember);
router.get('/:id/online', requireChannelReadAccess, getChannelOnlineStatus);

router.get('/:id/messages', requireChannelReadAccess, getChannelMessages);
router.post(
  '/:id/messages',
  writeRateLimiter,
  requireChannelMember,
  uploadChannelMedia.single('image'),
  postChannelMessage
);
router.delete('/:id/messages/:messageId', writeRateLimiter, requireChannelMember, deleteChannelMessage);

router.get('/:id/invites', requireChannelOwner, getChannelInvites);
router.post('/:id/invites', writeRateLimiter, requireChannelOwner, createChannelInvite);
router.delete('/:id/invites/:inviteId', writeRateLimiter, requireChannelOwner, revokeChannelInvite);

router.get('/:id/media/:filename', requireChannelReadAccess, serveChannelMedia);

export default router;
