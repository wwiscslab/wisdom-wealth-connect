import { Router } from 'express';
import { loginHandler, logoutHandler, meHandler, changePasswordHandler, requireAuth } from '../auth.js';
import { asyncHandler } from '../utils.js';

const router = Router();

router.post('/login', asyncHandler(loginHandler));
router.post('/logout', asyncHandler(logoutHandler));
router.get('/me', requireAuth, asyncHandler(meHandler));
router.post('/change-password', requireAuth, asyncHandler(changePasswordHandler));

export default router;
