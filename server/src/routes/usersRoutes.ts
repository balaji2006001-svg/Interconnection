import { Router } from 'express';
import {
  acceptFollowRequest,
  blockUser,
  declineFollowRequest,
  deleteMyAccount,
  followUser,
  getBlockedUsers,
  getFollowers,
  getFollowing,
  getFollowRequests,
  getUserProfile,
  removeFollower,
  searchUsers,
  unblockUser,
  unfollowUser,
  updatePrivacySettings,
  updateProfile,
} from '../controllers/usersController';
import { requireAuth } from '../middleware/auth';
import { uploadImage } from '../middleware/upload';
import { searchRateLimiter, writeRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.use(requireAuth);

router.get('/search', searchRateLimiter, searchUsers);
router.get('/follow-requests', getFollowRequests);
router.post('/follow-requests/:followerId/accept', writeRateLimiter, acceptFollowRequest);
router.post('/follow-requests/:followerId/decline', writeRateLimiter, declineFollowRequest);

router.get('/blocked', getBlockedUsers);
router.put('/privacy-settings', writeRateLimiter, updatePrivacySettings);
router.put('/profile', writeRateLimiter, uploadImage.single('profile_image'), updateProfile);
router.delete('/me', writeRateLimiter, deleteMyAccount);

router.get('/:id', getUserProfile);
router.get('/:id/followers', getFollowers);
router.get('/:id/following', getFollowing);
router.post('/:id/follow', writeRateLimiter, followUser);
router.delete('/:id/follow', writeRateLimiter, unfollowUser);
router.delete('/:id/follower', writeRateLimiter, removeFollower);
router.post('/:id/block', writeRateLimiter, blockUser);
router.delete('/:id/block', writeRateLimiter, unblockUser);

export default router;
