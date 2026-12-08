import { Router } from 'express';
import {
  changePassword,
  getCurrentUser,
  login,
  logout,
  requestRegistrationCode,
  resendRegistrationCode,
  verifyRegistrationCode,
} from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import {
  authRateLimiter,
  emailSendRateLimiter,
  emailVerifyRateLimiter,
} from '../middleware/rateLimit';

const router = Router();

router.post('/register/request-code', emailSendRateLimiter, requestRegistrationCode);
router.post('/register/resend-code', emailSendRateLimiter, resendRegistrationCode);
router.post('/register/verify-code', emailVerifyRateLimiter, verifyRegistrationCode);

router.post('/login', authRateLimiter, login);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, getCurrentUser);
router.put('/password', requireAuth, changePassword);

export default router;
