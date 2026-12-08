import { Router } from 'express';
import {
  addComment,
  createPost,
  deletePost,
  getComments,
  getPosts,
  getSinglePost,
  likePost,
  unlikePost,
  updatePost,
} from '../controllers/postsController';
import { requireAuth } from '../middleware/auth';
import { uploadImage } from '../middleware/upload';
import { writeRateLimiter } from '../middleware/rateLimit';

const router = Router();

router.use(requireAuth);

router.get('/', getPosts);
router.post('/', writeRateLimiter, uploadImage.single('image'), createPost);
router.get('/:id', getSinglePost);
router.put('/:id', writeRateLimiter, updatePost);
router.delete('/:id', writeRateLimiter, deletePost);

router.post('/:id/like', writeRateLimiter, likePost);
router.delete('/:id/like', writeRateLimiter, unlikePost);

router.get('/:id/comments', getComments);
router.post('/:id/comments', writeRateLimiter, addComment);

export default router;
