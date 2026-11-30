import type { Request, Response, NextFunction } from 'express';
import { hasPermission } from '../services/permission.service.js';
import type { PermissionKey } from '../constants/permission.js';

export const requirePermission = (permission: PermissionKey) => async (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    try {
        if (!req.user?.id) return res.status(401).json({ success: false, message: 'Unauthorized' });
        if (!(await hasPermission(req.user.id, permission))) {
            return res.status(403).json({ success: false, message: `Missing permission: ${permission}` });
        }
        return next();
    } catch (error) {
        console.error('requirePermission error:', error);
        return res.status(500).json({ success: false, message: 'Permission check failed' });
    }
};
