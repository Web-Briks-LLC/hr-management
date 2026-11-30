import { model, Schema, Types } from 'mongoose';
import type { PermissionKey, PermissionScopeType } from '../constants/permission.js';

export interface IPermissionAssignment {
    permission: PermissionKey;
    scopeType: PermissionScopeType;
    scopeValue: string;
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const schema = new Schema<IPermissionAssignment>(
    {
        permission: { type: String, required: true, index: true },
        scopeType: { type: String, required: true, enum: ['role', 'department', 'designation', 'staff'], index: true },
        scopeValue: { type: String, required: true, trim: true, index: true },
        createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    },
    { timestamps: true },
);

schema.index({ permission: 1, scopeType: 1, scopeValue: 1 }, { unique: true });

export default model<IPermissionAssignment>('PermissionAssignment', schema);
