import type { Request, Response } from 'express';
import { z } from 'zod';
import {
    PERMISSION_KEYS,
    PERMISSION_SCOPE_TYPES,
} from '../constants/permission.js';
import {
    createPermissionAssignment,
    deletePermissionAssignment,
    listPermissionAssignments,
    getUserPermissions,
} from '../services/permission.service.js';

const createSchema = z.object({
    permission: z.enum(PERMISSION_KEYS),
    scopeType: z.enum(PERMISSION_SCOPE_TYPES),
    scopeValue: z.string().trim().min(1).max(120),
});

export async function getPermissions(_req: Request, res: Response) {
    return res.json({ success: true, permissions: PERMISSION_KEYS, assignments: await listPermissionAssignments() });
}

export async function getMyPermissions(req: Request, res: Response) {
    if (!req.user?.id) return res.status(401).json({ success: false, message: 'Unauthorized' });
    return res.json({ success: true, permissions: await getUserPermissions(req.user.id) });
}

export async function addPermission(req: Request, res: Response) {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(422).json({ success: false, message: 'Invalid permission assignment', errors: parsed.error.flatten() });
    try {
        const assignment = await createPermissionAssignment({ ...parsed.data, createdBy: req.user!.id });
        return res.status(201).json({ success: true, assignment });
    } catch (error: any) {
        if (error?.code === 11000) return res.status(409).json({ success: false, message: 'This permission is already assigned to that scope.' });
        throw error;
    }
}

export async function removePermission(req: Request, res: Response) {
    const removed = await deletePermissionAssignment(req.params.id!);
    if (!removed) return res.status(404).json({ success: false, message: 'Permission assignment not found' });
    return res.json({ success: true });
}
