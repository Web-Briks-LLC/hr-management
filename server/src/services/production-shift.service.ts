import type { Types } from 'mongoose';
import Shift from '../models/shift.model.js';
import Assignment from '../models/shift-assignment.model.js';
import Overtime from '../models/overtime.model.js';
import Staff from '../models/staff.model.js';
import Order from '../models/order.model.js';
import { orderIsClosedForProduction, orderCompletedByPayment } from './production-order-status.js';
import Session from '../models/production-session.model.js';
import type { IProductionWorkSession } from '../types/production-session.type.js';
import { getBDStartOfDay, getBDWeekDay } from '../utils/date.util.js';
import { emitToPortal } from '../socket.js';
import notifications from './notification.service.js';

const DAY = 86400000;
const REMINDER = 10 * 60000;
type ShiftHours = {
    startTime?: string | null;
    endTime?: string | null;
    isFlexible?: boolean;
    workDays?: number[];
};
type Timer = Pick<IProductionWorkSession, '_id' | 'staffId' | 'startTime' | 'pauseHistory' | 'orderId' | 'status'>;

function minutes(value?: string | null) {
    const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value ?? '');
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
    return Number(match[1]) * 60 + Number(match[2]);
}

export function shiftOccurrence(shift: ShiftHours, at: Date) {
    const start = minutes(shift.startTime);
    const end = minutes(shift.endTime);
    if (start === null || end === null || start === end || shift.isFlexible) return null;
    let from = getBDStartOfDay(at).getTime() + start * 60000;
    if (from > at.getTime()) from -= DAY;
    const startTime = new Date(from);
    if (shift.workDays?.length && !shift.workDays.includes(getBDWeekDay(startTime))) return null;
    return { start: startTime, end: new Date(from + ((end - start + 1440) % 1440) * 60000) };
}

export const assignedShift = async (staffId: Types.ObjectId, at: Date) => {
    const day = getBDStartOfDay(at);
    const assignments = await Assignment.find({
        staffId, startDate: { $lt: new Date(day.getTime() + DAY) },
        $or: [{ endDate: null }, { endDate: { $gte: new Date(day.getTime() - DAY) } }],
    }).sort({ startDate: -1 }).lean();
    const shifts = await Shift.find({
        _id: { $in: assignments.map((row) => row.shiftId) }, isActive: true,
    }).lean();
    let fallback: (typeof shifts)[number] | undefined;
    for (const assignment of assignments) {
        const shift = shifts.find((item) => item._id.equals(assignment.shiftId));
        if (!shift) continue;
        const activeOn = (date: Date) => getBDStartOfDay(assignment.startDate) <= date &&
            (!assignment.endDate || getBDStartOfDay(assignment.endDate) >= date);
        const window = shiftOccurrence(shift, at);
        if (window && window.end > at && activeOn(getBDStartOfDay(window.start))) return shift;
        if (activeOn(day)) fallback ??= shift;
    }
    return fallback;
};

export async function productionShiftAt(staffId: Types.ObjectId, branchId: Types.ObjectId | undefined, at: Date) {
    const overtime = await Overtime.find({
        staffId, status: 'approved', shiftId: { $ne: null },
        actualStartTime: { $lte: at }, $or: [{ endTime: null }, { endTime: { $gt: at } }],
    }).select('shiftId actualStartTime endTime durationMinutes').sort({ actualStartTime: -1 }).lean();
    const slot = overtime.find((record) => (overtimeEnd(record)?.getTime() ?? 0) > +at);
    if (slot?.shiftId) return Shift.findById(slot.shiftId).lean();
    const assignment = await assignedShift(staffId, at);
    const scheduled = assignment && shiftOccurrence(assignment, at);
    if (assignment && (assignment.isFlexible || (scheduled && scheduled.end > at))) return assignment;
    if (!branchId) return null;
    const branch = await Shift.find({ branchId, isActive: true }).lean();
    const running = branch.filter((shift) => {
        const window = shiftOccurrence(shift, at);
        return window && window.end > at;
    });
    return running.length === 1 ? running[0] : null;
}

export const lastRunStart = (session: Pick<Timer, 'startTime' | 'pauseHistory'>) =>
    session.pauseHistory?.reduce((start, pause) =>
        pause.resumedAt && pause.resumedAt > start ? pause.resumedAt : start, session.startTime) ?? session.startTime;

export function overtimeEnd(overtime: { actualStartTime?: Date | undefined; durationMinutes?: number | undefined; endTime?: Date | undefined }) {
    if (!overtime.actualStartTime) return null;
    const allowed = +overtime.actualStartTime + (overtime.durationMinutes ?? 0) * 60000;
    return new Date(Math.min(allowed, overtime.endTime?.getTime() ?? allowed));
}

export async function productionOvertimeWindows(shiftIds: Types.ObjectId[], now: Date) {
    const records = await Overtime.find({
        shiftId: { $in: shiftIds }, status: 'approved', durationMinutes: { $gt: 0 },
        actualStartTime: { $gte: new Date(now.getTime() - 2 * DAY), $lte: now },
    }).select('shiftId actualStartTime endTime durationMinutes').lean();
    return Map.groupBy(records.flatMap((record) => {
        const end = overtimeEnd(record);
        return record.actualStartTime && end && end > record.actualStartTime
            ? [{ shiftId: String(record.shiftId), start: record.actualStartTime, end }] : [];
    }), (window) => window.shiftId);
}

export async function productionCutoff(staffId: Types.ObjectId, started: Date, now: Date) {
    const shift = await assignedShift(staffId, started);
    const occurrence = shift && shiftOccurrence(shift, started);
    const scheduled = occurrence && started < occurrence.end ? occurrence.end : null;
    const overtime = await Overtime.find({
        staffId, status: 'approved', actualStartTime: { $lte: now },
        durationMinutes: { $gt: 0 },
        $or: [{ endTime: null }, { endTime: { $gt: started } }],
    }).select('actualStartTime durationMinutes endTime').sort({ actualStartTime: 1 }).lean();
    let cutoff = scheduled;
    for (const ot of overtime) {
        const end = overtimeEnd(ot);
        if (!end || !ot.actualStartTime || end <= started || ot.actualStartTime > (cutoff ?? started)) continue;
        if (!cutoff || end > cutoff) cutoff = end;
    }
    return cutoff;
}

export async function holdExpiredProductionSession(session: Timer, now: Date, shiftEnd?: Date | null) {
    if (session.status !== 'active') return false;
    const started = lastRunStart(session);
    const scheduled = shiftEnd === undefined ? await productionCutoff(session.staffId, started, now) : shiftEnd;
    const order = await Order.findById(session.orderId).select('status timeline').lean();
    const isClosed = !order || (orderIsClosedForProduction(order.status) && !orderCompletedByPayment(order));
    const closedAt = isClosed ? order?.timeline?.findLast((entry) => entry.status === order.status)?.timestamp ?? now : null;
    const orderEnd = closedAt && closedAt <= now ? new Date(Math.max(+closedAt, +started)) : null;
    const orderClosed = orderEnd && (!scheduled || orderEnd < scheduled);
    const cutoff = orderClosed ? orderEnd : scheduled;
    if (!cutoff || cutoff > now) return false;
    const result = await Session.updateOne(
        { _id: session._id, status: 'active', 'pauseHistory.resumedAt': { $not: { $gt: started } } },
        {
            $set: { status: 'paused', pausedAt: cutoff },
            $push: { pauseHistory: { pausedAt: cutoff, resumedAt: null, byUserId: null, reason: orderClosed ? 'order_closed' : 'shift_end' } },
        },
    );
    return result.modifiedCount > 0;
}

export async function processProductionShiftTimers(staffId?: Types.ObjectId, remind = false, now = new Date()) {
    const sessions = await Session.find({ status: 'active', ...(staffId ? { staffId } : {}) }).lean();
    const cutoffs = new Map<string, Date | null>();
    await Promise.all(sessions.map(async (session) => {
        const started = lastRunStart(session);
        const cutoff = await productionCutoff(session.staffId, started, now);
        cutoffs.set(String(session._id), cutoff);
        if (await holdExpiredProductionSession(session, now, cutoff)) {
            void emitToPortal('production:session_paused', { sessionId: session._id, orderId: session.orderId });
            return;
        }
        if (!cutoff || cutoff <= now) return;
        if (!remind || cutoff.getTime() - now.getTime() > REMINDER) return;
        const staff = await Staff.findById(session.staffId).select('userId').lean();
        if (!staff?.userId) return;
        const claim = await Session.updateOne(
            { _id: session._id, status: 'active', shiftReminderFor: { $ne: cutoff } },
            { $set: { shiftReminderFor: cutoff } },
        );
        if (!claim.modifiedCount) return;
        try {
            await notifications.createNotification({
                userId: staff.userId, type: 'production', title: 'Your production shift is ending',
                message: 'Submit your work or put it on hold before the timer pauses automatically.',
                resourceType: 'production', resourceId: session.orderId, actionUrl: '/production',
            });
        } catch (error) {
            await Session.updateOne({ _id: session._id, shiftReminderFor: cutoff }, { $unset: { shiftReminderFor: 1 } });
            throw error;
        }
    }));
    return cutoffs;
}
