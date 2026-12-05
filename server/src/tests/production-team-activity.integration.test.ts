import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import Order from '../models/order.model.js';
import Staff from '../models/staff.model.js';
import User from '../models/user.model.js';
import Shift from '../models/shift.model.js';
import Assignment from '../models/shift-assignment.model.js';
import Session from '../models/production-session.model.js';
import Image from '../models/order-image.model.js';
import Overtime from '../models/overtime.model.js';
import Notification from '../models/notification.model.js';
import '../models/client.model.js';
import '../models/return-file-format.model.js';
import orders from '../services/order.service.js';
import { ProductionCloseConflict } from '../services/production-order-status.js';

test('Team Activity attributes overnight work, cutoff, overtime, submissions and QA', async () => {
    const uri = process.env.PRODUCTION_TEST_MONGO || 'mongodb://127.0.0.1:27017/?directConnection=true';
    process.env.MONGO_URI = uri;
    process.env.DB_NAME = 'team_activity_test_auth';
    const [{ default: production }, { processProductionShiftTimers }, { client: nativeMongoClient }] = await Promise.all([
        import('../services/production.service.js'),
        import('../services/production-shift.service.js'),
        import('../lib/db.js'),
    ]);
    await mongoose.connect(uri, { dbName: `team_activity_test_${Date.now()}`, autoIndex: false });
    const RealDate = Date;
    const at = (value: string) => new RealDate(`2026-12-03T${value}:00+06:00`);
    let now = at('05:50');
    const Clock = function Date(...args: unknown[]) {
        if (!new.target) return now.toString();
        return Reflect.construct(RealDate, args.length ? args : [+now]);
    } as unknown as DateConstructor;
    Object.defineProperty(Clock, 'prototype', { value: RealDate.prototype });
    Object.setPrototypeOf(Clock, RealDate);
    Object.defineProperty(Clock, 'now', { value: () => +now });
    Object.defineProperty(RealDate.prototype, 'constructor', { value: Clock });
    globalThis.Date = Clock;
    const id = () => new Types.ObjectId();
    const branchId = id(), night = id(), morning = id(), admin = id();
    try {
        await Shift.collection.insertMany([
            { _id: night, branchId, name: 'Night', startTime: '22:00', endTime: '06:00', isActive: true },
            { _id: morning, branchId, name: 'Morning', startTime: '06:00', endTime: '14:00', isActive: true },
        ]);
        const person = async (name: string, shiftId?: Types.ObjectId, designation = 'Photo Editor') => {
            const userId = id(), staffId = id();
            await User.collection.insertOne({ _id: userId, name, role: 'staff' });
            await Staff.collection.insertOne({
                _id: staffId, userId, staffId: name, branchId, designation, department: 'Production', status: 'active',
            });
            if (shiftId) await Assignment.collection.insertOne({
                staffId, shiftId, startDate: new RealDate('2026-11-01T00:00:00+06:00'), isActive: true,
            });
            return { staffId, userId };
        };
        const worker = await person('Editor', night);
        const parallel = await person('Parallel editor', night);
        const ot = await person('Overtime editor', night);
        const legacy = await person('Legacy editor', morning);
        const qa = await person('Reviewer', morning, 'Quality Assurance');
        const unassigned = await person('Unassigned', undefined, 'Graphics Editor');
        await User.collection.insertOne({ _id: admin, name: 'Supervisor', role: 'admin' });
        const start = async (editor: Awaited<ReturnType<typeof person>>, orderName = 'Fixture order') => {
            const orderId = id();
            await Order.collection.insertOne({
                _id: orderId, orderName, status: 'pending', createdBy: admin, isPaid: false,
                clientId: id(), returnFileFormat: id(), orderDate: at('05:00'), deadline: at('18:00'),
                perImagePrice: 1, totalPrice: 1, imageQuantity: 1, imageRegistryLocked: true, timeline: [],
                requiredSteps: [{ name: 'Edit', code: 'edit' }],
            });
            await Image.create({ orderId, imageName: 'image.jpg', requiredSteps: ['Edit'] });
            const started = await production.startWorkSession({ orderId: String(orderId), imageNames: ['image.jpg'] }, String(editor.userId));
            return { orderId, sessionId: String(started.session._id) };
        };
        const batch = await start(worker);
        const parallelFirst = await start(parallel, 'Parallel order A');
        const overtimeBatch = await start(ot);
        const unassignedBatch = await start(unassigned);
        await Assignment.collection.updateOne({ staffId: worker.staffId }, {
            $set: { endDate: new RealDate('2026-12-02T00:00:00+06:00'), isActive: false },
        });
        await Assignment.collection.insertOne({
            staffId: worker.staffId, shiftId: morning, startDate: at('00:00'), isActive: true,
        });

        await assert.rejects(orders.updateOrderStatusWithTimeline(String(batch.orderId), 'ready_to_deliver', String(admin)), ProductionCloseConflict);
        await assert.rejects(orders.updateOrderInDB(String(batch.orderId), { status: 'completed' }), ProductionCloseConflict);
        await Order.updateOne({ _id: batch.orderId }, { $set: { isPaid: true } });
        assert.equal((await Order.findById(batch.orderId).lean())?.status, 'completed');
        assert.ok((await production.getSanitizedActiveOrders()).some((order) => order._id.equals(batch.orderId) && order.status === 'in_progress'));

        now = at('05:55');
        const parallelSecond = await start(parallel, 'Parallel order B');
        now = at('05:56');
        const parallelFeed = await production.getLiveWorkSessions(undefined, 'admin', String(night));
        const parallelRow = parallelFeed.roster.find((row) => row.name === 'Parallel editor');
        assert.equal(parallelRow?.state, 'working');
        assert.equal(parallelRow?.todaySeconds, 360);
        assert.deepEqual(
            parallelFeed.sessions.filter((row) => parallelRow?.sessionIds.some((id) => String(id) === String(row._id)))
                .map((row) => row.order.orderName).sort(),
            ['Parallel order A', 'Parallel order B'],
        );
        await processProductionShiftTimers(undefined, true, now);
        await processProductionShiftTimers(undefined, true, now);
        assert.equal(await Notification.countDocuments({ userId: worker.userId, title: 'Your production shift is ending' }), 1);

        now = at('06:05');
        await Overtime.collection.insertOne({
            staffId: ot.staffId, shiftId: night, date: at('00:00'), actualStartTime: at('06:00'),
            startTime: at('06:00'), durationMinutes: 30, status: 'approved', type: 'post_shift',
        });
        await processProductionShiftTimers(undefined, false, now);
        assert.equal(+(await Session.findById(batch.sessionId).lean())!.pausedAt!, +at('06:00'));
        for (const { sessionId } of [parallelFirst, parallelSecond]) {
            assert.equal(+(await Session.findById(sessionId).lean())!.pausedAt!, +at('06:00'));
        }
        assert.equal((await Session.findById(overtimeBatch.sessionId).lean())?.status, 'active');
        assert.equal(String((await Image.findOne({ orderId: batch.orderId }).lean())?.currentSessionId), batch.sessionId);
        let feed = await production.getLiveWorkSessions(undefined, 'admin', 'now');
        assert.ok(feed.sessions.some((row) => String(row._id) === overtimeBatch.sessionId && row.status === 'active'));
        assert.equal(feed.sessions.find((row) => String(row._id) === unassignedBatch.sessionId)?.reviewReason, 'No confirmed shift or active overtime');

        now = at('06:10');
        await production.resumeWorkSession(batch.sessionId, String(worker.userId));
        now = at('06:20');
        await production.adminFinishWorkSession({ sessionId: batch.sessionId, completedSteps: ['Edit'] }, String(admin));
        assert.equal((await Order.findById(batch.orderId).lean())?.status, 'completed');
        assert.equal((await Image.findOne({ orderId: batch.orderId }).lean())?.status, 'pending_qc');
        await assert.rejects(orders.updateOrderStatusWithTimeline(String(batch.orderId), 'ready_to_deliver', String(admin)), ProductionCloseConflict);
        now = at('06:22');
        await production.qcApproveImages({ orderId: String(batch.orderId), imageNames: ['image.jpg'] }, String(qa.userId));
        await orders.updateOrderStatusWithTimeline(String(batch.orderId), 'ready_to_deliver', String(admin));

        const legacyBatch = await start(legacy);
        now = at('06:25');
        await Order.collection.updateOne({ _id: legacyBatch.orderId }, {
            $set: {
                status: 'ready_to_deliver',
                timeline: [{ status: 'ready_to_deliver', timestamp: now, changedBy: admin }],
            },
        });
        now = at('06:40');
        await processProductionShiftTimers(undefined, false, now);
        assert.equal(+(await Session.findById(overtimeBatch.sessionId).lean())!.pausedAt!, +at('06:30'));
        const nightFeed = await production.getLiveWorkSessions(undefined, 'admin', String(night));
        const morningFeed = await production.getLiveWorkSessions(undefined, 'admin', String(morning));
        assert.equal(nightFeed.roster.find((row) => row.name === 'Overtime editor')?.todaySeconds, 2400);
        assert.equal(+(await Session.findById(legacyBatch.sessionId).lean())!.pausedAt!, +at('06:25'));
        assert.equal(morningFeed.sessions.find((row) => String(row._id) === legacyBatch.sessionId)?.reviewReason, 'Order is closed');
        assert.equal(nightFeed.roster.find((row) => row.name === 'Editor')?.todaySeconds, 600);
        assert.equal(nightFeed.roster.find((row) => row.name === 'Parallel editor')?.todaySeconds, 600);
        assert.equal(nightFeed.roster.find((row) => row.name === 'Editor')?.todayImages, 0);
        const submitted = morningFeed.roster.find((row) => row.name === 'Editor');
        assert.equal(submitted?.todaySeconds, 600);
        assert.equal(submitted?.todayImages, 1);
        assert.equal(submitted?.submittedSteps, 1);
        assert.equal(submitted?.state, 'finished');
        assert.equal(morningFeed.roster.find((row) => row.name === 'Reviewer')?.approvedImages, 1);

        await orders.deleteOrderFromDB(String(unassignedBatch.orderId));
        feed = await production.getLiveWorkSessions(undefined, 'admin', 'all');
        assert.equal(feed.sessions.find((row) => String(row._id) === unassignedBatch.sessionId)?.reviewReason, 'Order was removed');
        assert.ok(feed.roster.some((row) => row.name === 'Reviewer'));
    } finally {
        globalThis.Date = RealDate;
        Object.defineProperty(RealDate.prototype, 'constructor', { value: RealDate });
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
        await (await nativeMongoClient()).close();
    }
});
