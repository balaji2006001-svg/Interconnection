import { Router } from 'express';
import { deleteComment } from '../controllers/postsController';
import { requireAuth } from '../middleware/auth';
import { writeRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.use(requireAuth);
router.delete('/:id', writeRateLimiter, deleteComment);

export default router;
