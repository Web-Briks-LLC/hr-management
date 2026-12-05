import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import mongoose, { Types } from 'mongoose';
import app from '../app.js';
import { client as mongoClient } from '../lib/db.js';
import Client from '../models/client.model.js';
import Staff from '../models/staff.model.js';
import Image from '../models/order-image.model.js';
import Event from '../models/production-event.model.js';
import { ensureDefaultPermissionAssignments } from '../services/permission.service.js';

// Run with a dedicated DB_NAME/MONGO_URI. Never write test accounts to the normal local database.
test('live HTTP flow with three independent accounts', async () => {
    const dbName = process.env.DB_NAME || '';
    assert.match(dbName, /^codex_live_test_/);
    assert.ok(process.env.MONGO_URI?.includes(`/${dbName}?`));
    await mongoose.connect(process.env.MONGO_URI!, { autoIndex: false });
    await Image.createIndexes();
    await Event.createIndexes();
    await ensureDefaultPermissionAssignments();
    const listener = app.listen(0);
    const address = listener.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const db = (await mongoClient()).db(dbName);
    const post = async (path: string, body: unknown, cookie?: string, method = 'POST') => {
        const res = await fetch(`${base}${path}`, { method, headers: {
            'content-type': 'application/json', ...(cookie ? { cookie } : {}),
        }, body: JSON.stringify(body) });
        const raw = await res.text();
        return { status: res.status, body: raw ? JSON.parse(raw) as any : {}, cookies: res.headers.getSetCookie() };
    };
    const createAccount = async (label: string, role: string) => {
        const email = `codex-${label}-${randomBytes(4).toString('hex')}@example.invalid`;
        const password = randomBytes(18).toString('base64url');
        const userId = new Types.ObjectId();
        const now = new Date();
        await db.collection('user').insertOne({ _id: userId, name: `Test ${label}`, email,
            role, emailVerified: true, createdAt: now, updatedAt: now });
        await db.collection('account').insertOne({ userId, accountId: String(userId), providerId: 'credential',
            password: await hashPassword(password), createdAt: now, updatedAt: now });
        await Staff.collection.insertOne({ userId, staffId: `TEST-${label}`, phone: `019${randomBytes(4).toString('hex')}`,
            status: 'active', inactivePeriods: [] });
        const signin = await post('/api/auth/sign-in/email', { email, password });
        assert.equal(signin.status, 200, JSON.stringify(signin.body));
        const cookie = signin.cookies.map((value) => value.split(';')[0]).join('; ');
        assert.ok(cookie.includes('session_token'));
        return { id: String(userId), cookie };
    };
    try {
        const admin = await createAccount('admin', 'admin');
        const editorA = await createAccount('editor-a', 'staff');
        const editorB = await createAccount('editor-b', 'staff');
        const service = await post('/api/services', { name: 'Live Test Editing', steps: [
            { name: 'Path', code: 'path', order: 0 },
            { name: 'Resize', code: 'resize', order: 1 },
        ] }, admin.cookie);
        assert.equal(service.status, 201, JSON.stringify(service.body));
        const serviceId = service.body.data._id;
        const client = await Client.create({ clientId: 'CODEX-LIVE-CLIENT', name: 'Codex Live Test',
            emails: ['codex-client@example.invalid'], currency: 'USD', status: 'active', createdBy: new Types.ObjectId(admin.id) });
        const orderInput = {
            orderName: 'Codex Live Test Order', clientId: String(client._id), orderDate: new Date().toISOString(),
            deadline: new Date(Date.now() + 86400000).toISOString(), imageQuantity: 2,
            imageNames: ['SPD1308.jpg', 'SPD1312.jpg'], perImagePrice: 0, totalPrice: 0,
            services: [serviceId], requiredSteps: service.body.data.steps.map((step: any) => ({
                stepId: step._id, name: step.name, code: step.code, serviceId,
            })), returnFileFormat: String(new Types.ObjectId()),
        };
        const order = await post('/api/orders', orderInput, admin.cookie);
        assert.equal(order.status, 201, JSON.stringify(order.body));
        const orderId = order.body.data._id;
        const listedResponse = await fetch(`${base}/api/orders`, { headers: { cookie: admin.cookie } });
        assert.equal(listedResponse.status, 200);
        const listed = await listedResponse.json() as any;
        assert.equal(listed.data[0].imageRegistryLocked, true);
        assert.deepEqual(listed.data[0].requiredSteps.map((step: any) => step.name), ['Path', 'Resize']);
        const matched = await post('/api/production/orders/resolve', { imageNames: orderInput.imageNames }, editorA.cookie);
        assert.equal(matched.status, 200, JSON.stringify(matched.body));
        assert.equal(matched.body.data.orderId, orderId);
        assert.equal(matched.body.data.clientId, 'CODEX-LIVE-CLIENT');
        const wrongName = await post('/api/production/orders/resolve', { imageNames: ['SPD1308.png'] }, editorA.cookie);
        assert.equal(wrongName.status, 409);
        const startBody = { orderId, imageNames: ['SPD1308.jpg'] };
        const claims = await Promise.all([
            post('/api/production/session/start', startBody, editorA.cookie),
            post('/api/production/session/start', startBody, editorB.cookie),
        ]);
        assert.deepEqual(claims.map((item) => item.status).sort(), [201, 400]);
        const winner = claims[0]!.status === 201 ? editorA : editorB;
        const loser = claims[0]!.status === 201 ? editorB : editorA;
        const firstSession = claims.find((item) => item.status === 201)!.body.data.session._id;
        const secondOrder = await post('/api/orders', { ...orderInput, orderName: 'Codex Duplicate Test',
            imageQuantity: 1, imageNames: ['SPD1308.jpg'] }, admin.cookie);
        assert.equal(secondOrder.status, 201, JSON.stringify(secondOrder.body));
        const additionalWork = await post('/api/production/session/start', {
            orderId: secondOrder.body.data._id, imageNames: ['SPD1308.jpg'],
        }, winner.cookie);
        assert.equal(additionalWork.status, 201, JSON.stringify(additionalWork.body));
        const additionalId = additionalWork.body.data.session._id;
        const workstation = await fetch(`${base}/api/production/session/active`, { headers: { cookie: winner.cookie } });
        assert.equal(workstation.status, 200);
        const { data: primarySession, activeSessions } = await workstation.json() as {
            data: { _id: string }; activeSessions: {_id: string}[];
        };
        assert.equal(primarySession._id, firstSession);
        assert.deepEqual(activeSessions.map((row) => row._id), [firstSession, additionalId]);
        const closeWithOpenBatch = await post(`/api/orders/${orderId}/status`, {
            status: 'ready_to_deliver',
        }, admin.cookie, 'PATCH');
        assert.equal(closeWithOpenBatch.status, 409);
        const live = await fetch(`${base}/api/production/sessions/live?shiftId=all`, {
            headers: { cookie: admin.cookie },
        });
        assert.equal(live.status, 200);
        const liveData = await live.json() as { data: { sessions: { _id: string; reviewReason?: string }[] } };
        assert.equal(liveData.data.sessions.find((row) => row._id === firstSession)?.reviewReason,
            'No confirmed shift or active overtime');
        assert.ok(liveData.data.sessions.some((row) => row._id === additionalId));
        const partial = await post('/api/production/session/finish', { sessionId: firstSession, completedSteps: ['Path'] }, winner.cookie);
        assert.equal(partial.status, 200, JSON.stringify(partial.body));
        assert.equal((await Image.findOne({ orderId, imageName: 'SPD1308.jpg' }).lean())?.status, 'partially_completed');
        const remaining = await fetch(`${base}/api/production/session/active`, { headers: { cookie: winner.cookie } });
        const remainingData = await remaining.json() as { activeSessions: {_id: string}[] };
        assert.deepEqual(remainingData.activeSessions.map((row) => row._id), [additionalId]);
        const second = await post('/api/production/session/start', startBody, loser.cookie);
        assert.equal(second.status, 201, JSON.stringify(second.body));
        const forbiddenQc = await post('/api/production/session/finish', {
            sessionId: second.body.data.session._id, completedSteps: ['Resize'], qcCompleted: true,
        }, loser.cookie);
        assert.equal(forbiddenQc.status, 400);
        const completed = await post('/api/production/session/finish', {
            sessionId: second.body.data.session._id, completedSteps: ['Resize'],
        }, loser.cookie);
        assert.equal(completed.status, 200, JSON.stringify(completed.body));
        assert.equal((await Image.findOne({ orderId, imageName: 'SPD1308.jpg' }).lean())?.status, 'pending_qc');
        const approved = await post('/api/production/images/qc-approve', { orderId, imageNames: ['SPD1308.jpg'] }, admin.cookie);
        assert.equal(approved.status, 200, JSON.stringify(approved.body));
        const adminWork = await post('/api/production/session/start', { orderId, imageNames: ['SPD1312.jpg'] }, admin.cookie);
        assert.equal(adminWork.status, 201, JSON.stringify(adminWork.body));
        const bypass = await post('/api/production/session/finish', {
            sessionId: adminWork.body.data.session._id, completedSteps: ['Path', 'Resize'], qcCompleted: true,
        }, admin.cookie);
        assert.equal(bypass.status, 200, JSON.stringify(bypass.body));
        assert.equal((await Image.findOne({ orderId, imageName: 'SPD1312.jpg' }).lean())?.status, 'completed');
        const edit = await post(`/api/orders/${orderId}`, { notes: 'Live test metadata edit' }, admin.cookie, 'PATCH');
        assert.equal(edit.status, 200, JSON.stringify(edit.body));
        const locked = await post(`/api/orders/${orderId}`, { imageQuantity: 3 }, admin.cookie, 'PATCH');
        assert.equal(locked.status, 409);
        const ambiguous = await post('/api/production/orders/resolve', { imageNames: ['SPD1308.jpg'] }, editorA.cookie);
        assert.equal(ambiguous.status, 409);
        assert.equal(ambiguous.body.candidates.length, 2);
        console.log('Live HTTP: 3 accounts, service/order create, exact match, competing claim, partial handover, QC, bypass, edit lock, duplicate choice passed.');
    } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await (await mongoClient()).close();
        await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
});
