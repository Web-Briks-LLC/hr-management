import { Router } from 'express';
import { authorize } from '../middlewares/authorize.js';
import { Role } from '../constants/role.js';
import { addPermission, getMyPermissions, getPermissions, removePermission } from '../controllers/permission.controller.js';

const router = Router();
const managers = [Role.SUPER_ADMIN, Role.ADMIN, Role.HR_MANAGER];

router.get('/', authorize(...managers), getPermissions);
router.get('/me', getMyPermissions);
router.post('/', authorize(...managers), addPermission);
router.delete('/:id', authorize(...managers), removePermission);

export { router as permissionRoute };
