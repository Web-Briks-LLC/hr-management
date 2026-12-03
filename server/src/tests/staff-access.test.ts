import assert from 'node:assert/strict';
import test from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { APIError } from 'better-auth/api';
import { customSession } from 'better-auth/plugins';
import { Types } from 'mongoose';
import { checkStaffSession, staffAccessOptions } from '../lib/staff-access.js';
import StaffModel from '../models/staff.model.js';
import { getBDStartOfDay } from '../utils/date.util.js';

test('staff status gates sign-in, existing sessions and authenticated account requests', async t => {
    const userId = new Types.ObjectId();
    const staff: { userId: Types.ObjectId; status: string; exitDate?: Date } = { userId, status: 'active' };
    t.mock.method(StaffModel.collection, 'find', (filter: { userId: { $in: Types.ObjectId[] } }) => ({
        toArray: async () => filter.userId.$in.some(id => id.equals(userId)) ? [staff] : [],
    }));

    const db: Record<string, unknown[]> = { user: [], account: [], session: [], verification: [] };
    const baseURL = 'http://localhost:5000';
    const auth = betterAuth({
        ...staffAccessOptions,
        baseURL,
        secret: 'staff-access-regression-test-secret',
        database: memoryAdapter(db),
        advanced: {
            database: {
                generateId: ({ model }) =>
                    model === 'user' && !db.user?.length ? String(userId) : String(new Types.ObjectId()),
            },
        },
        emailAndPassword: { enabled: true, autoSignIn: false },
        plugins: [customSession(checkStaffSession)],
        rateLimit: { enabled: false },
        logger: { disabled: true },
    });

    const credentials = { email: 'employee@example.invalid', password: 'test-password' };
    const request = (path: string, body?: unknown, cookie?: string) =>
        auth.handler(new Request(`${baseURL}/api/auth${path}`, {
            method: body ? 'POST' : 'GET',
            headers: { origin: baseURL, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}),
        }));

    await auth.api.signUpEmail({ body: { ...credentials, name: 'Employee' } });
    const signedIn = await request('/sign-in/email', credentials);
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().map(header => header.split(';')[0]).join('; ');
    assert.match(cookie, /session_token=/);

    const assertDenied = async (response: Response, code: string) => {
        assert.equal(response.status, 403);
        const body = await response.json() as { code: string; message: string };
        assert.equal(body.code, code);
        assert.match(body.message, /contact your administrator/i);
        assert.doesNotMatch(response.headers.get('set-cookie') || '', /session_token=/);
    };

    for (const status of ['inactive', 'terminated']) {
        staff.status = status;
        const code = `STAFF_${status.toUpperCase()}`;
        const wrongPassword = await request('/sign-in/email', { ...credentials, password: 'wrong-password' });
        assert.equal(wrongPassword.status, 401);
        await assertDenied(await request('/sign-in/email', credentials), code);
        await assertDenied(await request('/get-session', undefined, cookie), code);
        await assertDenied(await request('/update-user', { name: 'Blocked update' }, cookie), code);
        await assert.rejects(auth.api.getSession({ headers: { cookie } }), (error: unknown) => {
            assert.ok(error instanceof APIError);
            assert.equal(error.statusCode, 403);
            assert.equal(error.body?.code, code);
            return true;
        });
        assert.equal(db.session?.length, 1);
    }

    staff.exitDate = getBDStartOfDay();
    assert.equal((await request('/get-session', undefined, cookie)).status, 200, 'the last active day is inclusive');
    staff.exitDate = getBDStartOfDay(Date.now() - 86_400_000);
    await assertDenied(await request('/get-session', undefined, cookie), 'STAFF_TERMINATED');

    staff.status = 'active';
    delete staff.exitDate;
    assert.equal((await request('/get-session', undefined, cookie)).status, 200);

    const admin = { email: 'admin@example.invalid', password: 'admin-password' };
    await auth.api.signUpEmail({ body: { ...admin, name: 'Admin without staff profile' } });
    assert.equal((await request('/sign-in/email', admin)).status, 200);

    staff.status = 'inactive';
    assert.equal((await request('/sign-out', {}, cookie)).status, 200);
});
