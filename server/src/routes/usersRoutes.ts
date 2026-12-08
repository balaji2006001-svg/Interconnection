import { Router } from 'express';
import {
  followUser,
  getOnlineUsers,
  getUserProfile,
  listUsers,
  unfollowUser,
  updateProfile,
} from '../controllers/usersController';
import { requireAuth } from '../middleware/auth';
import { uploadImage } from '../middleware/upload';
import { writeRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.use(requireAuth);

router.get('/', listUsers);
router.get('/online', getOnlineUsers);
router.put('/profile', writeRateLimiter, uploadImage.single('profile_image'), updateProfile);
router.get('/:id', getUserProfile);
router.post('/:id/follow', writeRateLimiter, followUser);
router.delete('/:id/follow', writeRateLimiter, unfollowUser);

export default router;
