import assert from "node:assert/strict";
import test from "node:test";
import { calculateAdjustedSalary, formatPayrollLateTime, salaryAdjustmentAmount } from "./payroll-adjustments.js";

test("salary days use the unrounded monthly rate and accept partial days", () => {
    assert.equal(salaryAdjustmentAmount({ unit: "days", value: "3" }, 31000), 3100);
    assert.equal(salaryAdjustmentAmount({ unit: "days", value: "1.5" }, 31000), 1550);
    assert.equal(salaryAdjustmentAmount({ unit: "days", value: "1" }, 31000), 1033.33);
    assert.equal(salaryAdjustmentAmount({ unit: "amount", value: "450.5" }, 31000), 450.5);
});

test("day and amount adjustments combine with attendance-adjusted salary exactly once", () => {
    assert.deepEqual(calculateAdjustedSalary(30000, 28000, {
        bonus: { unit: "days", value: "1.5" },
        deduction: { unit: "amount", value: "500" },
    }), { bonus: 1500, deduction: 500, amount: 29000 });
    assert.deepEqual(calculateAdjustedSalary(31000, 28000, {
        bonus: { unit: "amount", value: "" },
        deduction: { unit: "days", value: "1" },
    }), { bonus: 0, deduction: 1033.33, amount: 26967 });
});

test("invalid adjustments and deductions above available pay cannot be confirmed", () => {
    assert.equal(salaryAdjustmentAmount({ unit: "days", value: "-1" }, 31000), null);
    assert.equal(salaryAdjustmentAmount({ unit: "amount", value: "Infinity" }, 31000), null);
    assert.equal(calculateAdjustedSalary(30000, 1500, {
        bonus: { unit: "amount", value: "0" },
        deduction: { unit: "days", value: "2" },
    }), null);
});

test("recorded late minutes also display as hours and minutes", () => {
    assert.equal(formatPayrollLateTime(82), "82 min · 1 hr 22 min");
    assert.equal(formatPayrollLateTime(0), "0 min · 0 hr 0 min");
});
