import { Router } from 'express';
import { createOrder, getActiveOrders, patchOrderStatus, predictOrder } from '../controllers/orders.controller.js';
import { requireAuth } from '../middleware/require-auth.js';

const router = Router();

router.post('/', requireAuth, createOrder);
router.post('/predict', requireAuth, predictOrder);
router.patch('/:id/status', requireAuth, patchOrderStatus);
router.get('/', requireAuth, getActiveOrders);

export default router;
