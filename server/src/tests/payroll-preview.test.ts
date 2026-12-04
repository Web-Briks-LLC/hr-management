import test from 'node:test';
import assert from 'node:assert/strict';
import { Types } from 'mongoose';
import StaffModel from '../models/staff.model.js';
import AttendanceDayModel from '../models/attendance-day.model.js';
import ShiftAssignmentModel from '../models/shift-assignment.model.js';
import OvertimeModel from '../models/overtime.model.js';
import ExpenseCategoryModel from '../models/expense-category.model.js';
import ShiftOffDateModel from '../models/shift-off-date.model.js';
import payrollService from '../services/payroll.service.js';

test('payroll preview excludes staff without eligible days instead of returning rows without amounts', async t => {
    const activeId = new Types.ObjectId();
    const inactiveId = new Types.ObjectId();
    const gapId = new Types.ObjectId();
    const exitedId = new Types.ObjectId();
    const base = { joinDate: new Date('2026-01-01'), salary: 30000, name: 'Example', designation: 'Staff' };
    t.mock.method(StaffModel, 'aggregate', async () => [
        { ...base, _id: activeId, status: 'active' },
        { ...base, _id: inactiveId, status: 'inactive' },
        { ...base, _id: gapId, status: 'active', inactivePeriods: [{ startDate: new Date('2026-10-31'), endDate: new Date('2026-12-01') }] },
        { ...base, _id: exitedId, status: 'terminated', exitDate: new Date('2026-11-15') },
    ]);
    t.mock.method(ShiftAssignmentModel, 'find', () => ({ populate: async () => [] }));
    t.mock.method(AttendanceDayModel, 'find', async () => []);
    t.mock.method(OvertimeModel, 'find', async () => []);
    t.mock.method(ExpenseCategoryModel, 'find', async () => []);
    t.mock.method(ShiftOffDateModel, 'find', () => ({ lean: async () => [] }));

    const result = await payrollService.getPayrollPreview({ month: '2026-11' });
    assert.deepEqual(result.staffs.map(row => String(row._id)), [String(activeId), String(exitedId)]);
    for (const row of result.staffs) {
        assert.equal(Number.isFinite(row.payableSalary), true);
        assert.equal(Number.isFinite(row.otPayable), true);
    }
    assert.deepEqual(result.alerts.map(alert => String(alert.staffId)), [String(activeId), String(exitedId)]);
});

test('payroll preview counts late arrivals and deducted days in the Bangladesh payroll month', async t => {
    const staffId = new Types.ObjectId();
    const cappedId = new Types.ObjectId();
    const date = (day: string) => new Date(`2026-${day}T00:00:00+06:00`);
    t.mock.method(StaffModel, 'aggregate', async () => [
        { _id: staffId, status: 'active', joinDate: date('09-01'), salary: 30000,
            inactivePeriods: [{ startDate: date('10-03'), endDate: date('10-03') }] },
        { _id: cappedId, status: 'active', joinDate: date('10-31'), salary: 30000 },
    ]);
    t.mock.method(ShiftAssignmentModel, 'find', () => ({ populate: async () => [] }));
    t.mock.method(AttendanceDayModel, 'find', async () => [
        { staffId, date: date('10-01'), status: 'late', lateMinutes: 17 },
        { staffId, date: date('10-02'), status: 'early_exit', lateMinutes: 65 },
        { staffId, date: date('10-03'), status: 'late', lateMinutes: 40 },
        { staffId, date: date('10-04'), status: 'late', lateMinutes: 0, isManual: true },
        { staffId, date: date('10-05'), status: 'present', lateMinutes: 26, isManual: true },
        { staffId, date: date('10-06'), status: 'absent', lateMinutes: 0 },
        { staffId: cappedId, date: date('10-31'), status: 'absent', lateMinutes: 0 },
    ]);
    t.mock.method(OvertimeModel, 'find', async () => []);
    t.mock.method(ExpenseCategoryModel, 'find', async () => []);
    t.mock.method(ShiftOffDateModel, 'find', () => ({ lean: async () => [] }));

    const { staffs } = await payrollService.getPayrollPreview({ month: '2026-10' });
    const [row, capped] = staffs;
    assert.equal(row.calendar.length, 31);
    assert.equal(row.calendar[0].date, '2026-10-01');
    assert.equal(row.calendar[1].lateMinutes, 65);
    assert.equal(row.calendar[3].lateMinutes, null);
    assert.equal(row.late, 3);
    assert.equal(row.lateMinutes, 82);
    assert.equal(row.lateDaysWithoutMinutes, 1);
    assert.equal(row.absent, 1);
    assert.equal(row.unemployedDays, 1);
    assert.equal(row.deductionDays, 2);
    assert.equal(row.deductionAmount, 2000);
    assert.equal(row.payableSalary, 28000);
    assert.equal(capped.unemployedDays, 30);
    assert.equal(capped.deductionDays, 30);
    assert.equal(capped.payableSalary, 0);
});
