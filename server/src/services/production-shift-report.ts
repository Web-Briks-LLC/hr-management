import type { Types } from 'mongoose';
import Assignment from '../models/shift-assignment.model.js';
import Event from '../models/production-event.model.js';
import Session from '../models/production-session.model.js';
import Overtime from '../models/overtime.model.js';
import { getBDStartOfDay } from '../utils/date.util.js';
import { lastRunStart, overtimeEnd, shiftOccurrence } from './production-shift.service.js';

const DAY = 86400000;
type Window = { start: Date; end: Date };
type WorkInterval = { start: number; end: number };
type Shift = Parameters<typeof shiftOccurrence>[0] & { _id: Types.ObjectId; branchId?: Types.ObjectId | undefined };

export async function productionShiftReport(
    shifts: Shift[], selected: Set<string>, window: Window,
    staff: { _id: Types.ObjectId; userId?: Types.ObjectId; branchId?: Types.ObjectId }[],
    now: Date, cutoffs: Map<string, Date | null>,
) {
    const staffIds = staff.map((row) => row._id);
    const users = new Map(staff.filter((row) => row.userId).map((row) => [String(row.userId), row._id]));
    const end = new Date(Math.min(window.end.getTime(), now.getTime() + 1));
    const [sessions, events, assignments, overtime] = await Promise.all([
        Session.find({
            staffId: { $in: staffIds }, startTime: { $lt: end },
            $or: [{ endTime: { $gte: window.start } }, { endTime: null, status: { $in: ['active', 'paused'] } }],
        }).select('staffId orderId shiftId startTime endTime durationSeconds status pauseHistory pausedAt totalPausedSeconds completedSteps imageNames').lean(),
        Event.find({
            $or: [{ fromStaffId: { $in: staffIds } }, { actorId: { $in: [...users.keys()] } }],
            action: { $in: ['submitted', 'supervisor_submitted', 'approved'] },
            createdAt: { $gte: window.start, $lt: end },
        }).select('sessionId orderId fromStaffId actorId action imageNames completedSteps qcApproved previousImages createdAt').lean(),
        Assignment.find({
            staffId: { $in: staffIds }, startDate: { $lt: new Date(getBDStartOfDay(end).getTime() + DAY) },
            $or: [{ endDate: null }, { endDate: { $gte: new Date(getBDStartOfDay(window.start).getTime() - DAY) } }],
        }).sort({ startDate: -1 }).lean(),
        Overtime.find({
            staffId: { $in: staffIds }, status: 'approved', actualStartTime: { $lt: end },
            $or: [{ endTime: null }, { endTime: { $gt: window.start } }],
        }).select('staffId shiftId actualStartTime endTime durationMinutes').lean(),
    ]);
    const staffAssignments = Map.groupBy(assignments, (record) => String(record.staffId));
    const shiftWindows: (Window & { id: string; day: number; branch: string })[] = [];
    for (let day = getBDStartOfDay(window.start).getTime() - DAY; day <= end.getTime(); day += DAY) {
        for (const shift of shifts) {
            const date = new Date(day + DAY - 1);
            const occurrence = shiftOccurrence(shift, date);
            if (occurrence && getBDStartOfDay(occurrence.start).getTime() === day) {
                shiftWindows.push({ ...occurrence, id: String(shift._id), day, branch: String(shift.branchId ?? '') });
            }
        }
    }
    const overtimeWindows = Map.groupBy(overtime.flatMap((row) => {
        if (!row.actualStartTime) return [];
        const end = overtimeEnd(row);
        return end && end > row.actualStartTime
            ? [{ staff: String(row.staffId), id: row.shiftId ? String(row.shiftId) : null, start: row.actualStartTime, end }]
            : [];
    }), (row) => row.staff);
    const assignedOn = (staffId: string, day: number) => staffAssignments.get(staffId)?.find((record) =>
        getBDStartOfDay(record.startDate).getTime() <= day &&
        (!record.endDate || getBDStartOfDay(record.endDate).getTime() >= day));
    const windowsByStaff = new Map(staff.map((record) => {
        const staffId = String(record._id);
        const flexible = [];
        for (let day = getBDStartOfDay(window.start).getTime(); day <= end.getTime(); day += DAY) {
            const assignment = assignedOn(staffId, day);
            if (assignment && shifts.some((shift) =>
                shift._id.equals(assignment.shiftId) && (shift.isFlexible || !shift.startTime || !shift.endTime))) {
                flexible.push({ id: String(assignment.shiftId), start: new Date(day), end: new Date(day + DAY), day, branch: String(record.branchId ?? '') });
            }
        }
        const branchWindows = shiftWindows.filter((period) => period.branch === String(record.branchId ?? '') ||
            String(assignedOn(staffId, period.day)?.shiftId) === period.id);
        return [staffId, [...branchWindows, ...flexible]];
    }));
    const matchesShift = (staffId: string, at: number) => {
        if (!selected.size) return true;
        const ot = overtimeWindows.get(staffId)?.find((entry) => +entry.start <= at && at < +entry.end);
        if (ot) return ot.id !== null && selected.has(ot.id);
        const overlapping = windowsByStaff.get(staffId)?.filter((entry) => +entry.start <= at && at < +entry.end) ?? [];
        const assigned = overlapping.find((entry) => String(assignedOn(staffId, entry.day)?.shiftId) === entry.id);
        if (assigned) return selected.has(assigned.id);
        return overlapping.length === 1 && selected.has(overlapping[0]!.id);
    };
    const rows = new Map(staffIds.map((id) => [String(id), {
        submitted: new Set<string>(), approved: new Set<string>(), steps: 0, seconds: 0, unallocatedSeconds: 0,
        lastEndTime: null as Date | null,
    }]));
    const workByStaff = new Map<string, WorkInterval[]>();
    for (const session of sessions) {
        const staffId = String(session.staffId);
        const row = rows.get(staffId)!;
        const from = Math.max(+session.startTime, +window.start);
        const to = Math.min(+(session.endTime ?? end), +now, +end);
        const unverifiedFrom = session.status === 'active' && cutoffs.get(String(session._id)) === null
            ? +lastRunStart(session) : to;
        if (unverifiedFrom < to && (!selected.size || matchesShift(staffId, Math.max(from, unverifiedFrom)))) {
            row.unallocatedSeconds += Math.max(0, Math.floor((to - Math.max(from, unverifiedFrom)) / 1000));
        }
        const countedUntil = Math.min(to, unverifiedFrom);
        const holds = (session.pauseHistory ?? []).map((pause) => ({
            start: +pause.pausedAt, end: +(pause.resumedAt ?? session.endTime ?? end),
        }));
        if (session.pausedAt && !holds.some((hold) => hold.start === +session.pausedAt!)) {
            holds.push({ start: +session.pausedAt, end: +(session.endTime ?? end) });
        }
        const boundaries = [from, countedUntil, ...holds.flatMap((hold) => [hold.start, hold.end]),
            ...(windowsByStaff.get(staffId) ?? []).flatMap((period) => [+period.start, +period.end]),
            ...(overtimeWindows.get(staffId) ?? []).flatMap((period) => [+period.start, +period.end]),
        ].filter((time) => time >= from && time <= countedUntil).sort((left, right) => left - right);
        const trackedBreakSeconds = (session.pauseHistory ?? []).reduce((total, pause) => total +
            (pause.resumedAt ? Math.max(0, Math.floor((+pause.resumedAt - +pause.pausedAt) / 1000)) : 0), 0);
        const hasUnknownBreaks = (session.totalPausedSeconds ?? 0) > trackedBreakSeconds;
        if (hasUnknownBreaks) {
            if (!selected.size && from === +session.startTime && session.endTime && to === +session.endTime) {
                row.seconds += session.durationSeconds ?? 0;
            } else if (!selected.size || matchesShift(staffId, from)) {
                row.unallocatedSeconds += Math.max(0, Math.floor((to - from) / 1000));
            }
            continue;
        }
        const intervals = workByStaff.get(staffId) ?? [];
        workByStaff.set(staffId, intervals);
        for (let i = 1; i < boundaries.length; i++) {
            const sliceStart = boundaries[i - 1]!;
            const sliceEnd = boundaries[i]!;
            if (sliceEnd > sliceStart && matchesShift(staffId, sliceStart) && !holds.some((hold) => hold.start <= sliceStart && sliceStart < hold.end)) {
                intervals.push({ start: sliceStart, end: sliceEnd });
            }
        }
    }
    for (const [staffId, intervals] of workByStaff) {
        let total = 0;
        let coveredUntil = -Infinity;
        for (const interval of intervals.sort((a, b) => a.start - b.start)) {
            total += Math.max(0, interval.end - Math.max(interval.start, coveredUntil));
            coveredUntil = Math.max(coveredUntil, interval.end);
        }
        rows.get(staffId)!.seconds += Math.floor(total / 1000);
    }
    const audited = new Set(events.filter((event) => event.sessionId).map((event) => String(event.sessionId)));
    for (const event of events) {
        const staffId = String(event.action === 'approved' ? users.get(String(event.actorId)) : event.fromStaffId ?? users.get(String(event.actorId)));
        const reviewer = String(users.get(String(event.actorId)));
        if (event.qcApproved && matchesShift(reviewer, +event.createdAt)) {
            const qaRow = rows.get(reviewer);
            for (const name of new Set(event.imageNames)) qaRow?.approved.add(`${event.orderId}/${name}`);
        }
        const row = rows.get(staffId);
        if (!row || !matchesShift(staffId, +event.createdAt)) continue;
        if (event.action !== 'approved' && (!row.lastEndTime || event.createdAt > row.lastEndTime)) row.lastEndTime = event.createdAt;
        const before = new Map(event.previousImages?.map((image) => [image.imageName, image]) ?? []);
        for (const name of new Set(event.imageNames)) {
            const key = `${event.orderId}/${name}`;
            if (event.action === 'approved') {
                if (before.get(name)?.status === 'pending_qc') row.approved.add(key);
            } else {
                const previousSteps = new Set(before.get(name)?.completedSteps?.map((step: { stepName: string }) => step.stepName) ?? []);
                const submitted = new Set(event.completedSteps.filter((step) => !previousSteps.has(step))).size;
                if (submitted) row.submitted.add(key);
                row.steps += submitted;
            }
        }
    }
    for (const session of sessions) {
        if (session.status !== 'completed' || !session.endTime || session.endTime < window.start || session.endTime >= end ||
            audited.has(String(session._id)) || !matchesShift(String(session.staffId), +session.endTime)) continue;
        const row = rows.get(String(session.staffId))!;
        if (!row.lastEndTime || session.endTime > row.lastEndTime) row.lastEndTime = session.endTime;
        for (const name of new Set(session.imageNames)) row.submitted.add(`${session.orderId}/${name}`);
        row.steps += new Set(session.completedSteps).size * new Set(session.imageNames).size;
    }
    return { rows, matchesShift, assignedOn, overtimeWindows };
}
