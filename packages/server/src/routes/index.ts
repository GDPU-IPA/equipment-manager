import { Router } from 'express';
import categoryRouter from './category.js';
import borrowRouter from './borrow.js';
import equipmentRouter from './equipment.js';
import userRouter, { registerRateLimit, registerUser } from './user.js';
import sessionRouter, { logoutCurrentSession } from './session.js';
import returnRecordRouter from './return-record.js';
import { requireAuth } from '../auth/require-auth.js';

export const apiRouter: Router = Router();

apiRouter.use('/session', sessionRouter);
apiRouter.post('/users', registerRateLimit, registerUser);
apiRouter.use('/categories', requireAuth, categoryRouter);
apiRouter.use('/borrows', requireAuth, borrowRouter);
apiRouter.use('/return-records', requireAuth, returnRecordRouter);
apiRouter.use('/equipments', requireAuth, equipmentRouter);
apiRouter.use('/user', requireAuth, userRouter);
apiRouter.post('/sessions/current', requireAuth, logoutCurrentSession);

export default apiRouter;
