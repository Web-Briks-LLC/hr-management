import type { BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { isObjectIdOrHexString } from 'mongoose';
import StaffModel from '../models/staff.model.js';
import { getBDDateString } from '../utils/date.util.js';

const accessErrors = {
    inactive: {
        code: 'STAFF_INACTIVE',
        message: 'Your staff account is inactive. You cannot use the portal. Contact your administrator for help.',
    },
    terminated: {
        code: 'STAFF_TERMINATED',
        message: 'Your employment has been terminated. You cannot use the portal. Contact your administrator for help.',
    },
} as const;

export async function getBlockedStaff(userIds: string[]) {
    const blocked = new Map<string, (typeof accessErrors)[keyof typeof accessErrors]>();
    const staffIds = userIds.filter(id => isObjectIdOrHexString(id));
    if (!staffIds.length) return blocked;

    const staff = await StaffModel.find({ userId: { $in: staffIds } })
        .select('userId status exitDate')
        .lean();
    const today = getBDDateString(new Date());
    for (const member of staff) {
        if (member.status !== 'inactive' && member.status !== 'terminated') continue;
        if (member.exitDate && getBDDateString(member.exitDate) >= today) continue;
        blocked.set(String(member.userId), accessErrors[member.status]);
    }
    return blocked;
}

async function assertStaffAccess(userId: string) {
    const error = (await getBlockedStaff([userId])).get(userId);
    if (error) throw new APIError('FORBIDDEN', error);
}

export async function checkStaffSession<T extends { user: { id: string } }>(session: T) {
    await assertStaffAccess(session.user.id);
    return session;
}

export const staffAccessOptions = {
    databaseHooks: {
        session: {
            create: {
                async before(session) {
                    await assertStaffAccess(session.userId);
                },
            },
        },
    },
    hooks: {
        before: createAuthMiddleware(async ctx => {
            // Session reads have their own check. Sign-out must be available after access ends.
            if (ctx.path === '/get-session' || ctx.path === '/sign-out' || ctx.path === '/sign-in/email') return;
            const session = await getSessionFromCtx(ctx);
            if (session) await checkStaffSession(session);
        }),
    },
} satisfies Pick<BetterAuthOptions, 'databaseHooks' | 'hooks'>;
