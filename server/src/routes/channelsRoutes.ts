import { Router } from 'express';
import {
  approveChannelJoinRequest,
  cancelMyJoinRequest,
  changeChannelPassword,
  createChannel,
  deleteChannel,
  deleteChannelMessage,
  getChannelDetails,
  getChannelJoinRequests,
  getChannelMembers,
  getChannelMessages,
  getChannelOnlineStatus,
  getChannels,
  getMyJoinRequests,
  joinPublicChannel,
  leaveChannel,
  postChannelMessage,
  regenerateChannelCode,
  rejectChannelJoinRequest,
  removeChannelMember,
  requestJoinPrivateChannel,
  serveChannelMedia,
  updateChannel,
} from '../controllers/channelsController';
import { requireAuth } from '../middleware/auth';
import {
  requireChannelMember,
  requireChannelOwner,
  requireChannelOwnerOrAdmin,
  requireChannelReadAccess,
} from '../middleware/channelAuth';
import { writeRateLimiter } from '../middleware/rateLimit';
import { uploadChannelMedia } from '../middleware/upload';

const router = Router();

router.use(requireAuth);

router.get('/', getChannels);
router.post('/', writeRateLimiter, createChannel);

// Private channel join request flow (replaces invite links)
router.post('/request-join', writeRateLimiter, requestJoinPrivateChannel);
router.get('/my-requests', getMyJoinRequests);
router.delete('/my-requests/:requestId', writeRateLimiter, cancelMyJoinRequest);

router.get('/:id', requireChannelReadAccess, getChannelDetails);
router.put('/:id', writeRateLimiter, requireChannelOwner, updateChannel);
router.delete('/:id', writeRateLimiter, requireChannelOwner, deleteChannel);

router.post('/:id/join', writeRateLimiter, joinPublicChannel);
router.post('/:id/leave', writeRateLimiter, requireChannelMember, leaveChannel);

router.put('/:id/password', writeRateLimiter, requireChannelOwner, changeChannelPassword);
router.post('/:id/regenerate-code', writeRateLimiter, requireChannelOwner, regenerateChannelCode);

router.get('/:id/requests', requireChannelOwnerOrAdmin, getChannelJoinRequests);
router.post('/:id/requests/:requestId/approve', writeRateLimiter, requireChannelOwnerOrAdmin, approveChannelJoinRequest);
router.post('/:id/requests/:requestId/reject', writeRateLimiter, requireChannelOwnerOrAdmin, rejectChannelJoinRequest);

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

router.get('/:id/media/:filename', requireChannelReadAccess, serveChannelMedia);

export default router;
