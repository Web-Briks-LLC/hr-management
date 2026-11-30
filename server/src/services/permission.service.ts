import { Types } from 'mongoose';
import UserModel from '../models/user.model.js';
import StaffModel from '../models/staff.model.js';
import PermissionAssignmentModel from '../models/permission-assignment.model.js';
import {
    DEFAULT_PERMISSION_ASSIGNMENTS,
    PERMISSION_KEYS,
    type PermissionKey,
    type PermissionScopeType,
} from '../constants/permission.js';

export async function ensureDefaultPermissionAssignments() {
    await PermissionAssignmentModel.bulkWrite(
        DEFAULT_PERMISSION_ASSIGNMENTS.map((assignment) => ({
            updateOne: {
                filter: assignment,
                update: { $setOnInsert: { ...assignment } },
                upsert: true,
            },
        })),
        { ordered: false },
    ).catch(async (error: any) => {
        // The zero ObjectId is only used for bootstrap records; if the schema rejects
        // it in a future deployment, leave existing assignments untouched.
        if (error?.code !== 11000) throw error;
    });
}

export async function hasPermission(userId: string, permission: PermissionKey) {
    const user = await UserModel.findById(userId).select('role').lean();
    if (!user?.role) return false;

    const staff = await StaffModel.findOne({ userId: new Types.ObjectId(userId) })
        .select('department designation')
        .lean();

    const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const scopes = [
        { scopeType: 'role', scopeValue: normalize(user.role) },
        ...(staff?.department ? [{ scopeType: 'department', scopeValue: normalize(staff.department) }] : []),
        ...(staff?.designation ? [{ scopeType: 'designation', scopeValue: normalize(staff.designation) }] : []),
        { scopeType: 'staff', scopeValue: userId },
    ];

    return !!(await PermissionAssignmentModel.exists({ permission, $or: scopes }));
}

export async function getUserPermissions(userId: string) {
    const user = await UserModel.findById(userId).select('role').lean();
    if (!user?.role) return [] as PermissionKey[];

    const staff = await StaffModel.findOne({ userId: new Types.ObjectId(userId) })
        .select('department designation')
        .lean();
    const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const scopes = [
        { scopeType: 'role', scopeValue: normalize(user.role) },
        ...(staff?.department ? [{ scopeType: 'department', scopeValue: normalize(staff.department) }] : []),
        ...(staff?.designation ? [{ scopeType: 'designation', scopeValue: normalize(staff.designation) }] : []),
        { scopeType: 'staff', scopeValue: userId },
    ];

    const assignments = await PermissionAssignmentModel.find({ $or: scopes }).select('permission').lean();
    return [...new Set(assignments.map((assignment) => assignment.permission))] as PermissionKey[];
}

export async function getUserIdsWithPermission(permission: PermissionKey) {
    const assignments = await PermissionAssignmentModel.find({ permission }).lean();
    const normalize = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    const roleValues = assignments.filter((item) => item.scopeType === 'role').map((item) => item.scopeValue);
    const departmentValues = new Set(assignments.filter((item) => item.scopeType === 'department').map((item) => normalize(item.scopeValue)));
    const designationValues = new Set(assignments.filter((item) => item.scopeType === 'designation').map((item) => normalize(item.scopeValue)));
    const staffValues = new Set(assignments.filter((item) => item.scopeType === 'staff').map((item) => item.scopeValue));

    const users = await UserModel.find(roleValues.length ? { role: { $in: roleValues } } : {}).select('_id role').lean();
    const userIds = new Set(users.filter((user) => roleValues.includes(user.role)).map((user) => String(user._id)));
    const staff = await StaffModel.find({}).select('userId department designation').lean();
    for (const member of staff) {
        if (
            departmentValues.has(normalize(member.department || '')) ||
            designationValues.has(normalize(member.designation || '')) ||
            staffValues.has(String(member.userId))
        ) {
            userIds.add(String(member.userId));
        }
    }
    return [...userIds];
}

export async function listPermissionAssignments() {
    return PermissionAssignmentModel.find().sort({ permission: 1, scopeType: 1, scopeValue: 1 }).lean();
}

export async function createPermissionAssignment(input: {
    permission: PermissionKey;
    scopeType: PermissionScopeType;
    scopeValue: string;
    createdBy: string;
}) {
    return PermissionAssignmentModel.create({
        ...input,
        scopeValue: input.scopeType === 'staff'
            ? input.scopeValue
            : input.scopeValue.trim().toLowerCase().replace(/[\s-]+/g, '_'),
        createdBy: new Types.ObjectId(input.createdBy),
    });
}

export async function deletePermissionAssignment(id: string) {
    return PermissionAssignmentModel.findByIdAndDelete(id);
}

export { PERMISSION_KEYS };
