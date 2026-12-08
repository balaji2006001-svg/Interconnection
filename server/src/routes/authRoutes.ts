import { Router } from 'express';
import {
  changePassword,
  getCurrentUser,
  login,
  logout,
  register,
} from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import { authRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.post('/register', authRateLimiter, register);
router.post('/login', authRateLimiter, login);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, getCurrentUser);
router.put('/password', requireAuth, changePassword);

export default router;
