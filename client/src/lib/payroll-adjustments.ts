export type PayrollAdjustmentInput = {
    unit: "amount" | "days";
    value: string;
};

export type SalaryAdjustment = {
    baseAmount: number;
    bonus: PayrollAdjustmentInput;
    deduction: PayrollAdjustmentInput;
    note: string;
};

export function salaryAdjustmentAmount(input: PayrollAdjustmentInput, salary: number) {
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) return null;
    const amount = input.unit === "days" ? value * salary / 30 : value;
    const cents = Math.round(amount * 100);
    return Number.isSafeInteger(cents) && cents >= 0 ? cents / 100 : null;
}

export function calculateAdjustedSalary(
    salary: number,
    baseAmount: number,
    adjustments?: Pick<SalaryAdjustment, "bonus" | "deduction">,
) {
    const bonus = adjustments ? salaryAdjustmentAmount(adjustments.bonus, salary) : 0;
    const deduction = adjustments ? salaryAdjustmentAmount(adjustments.deduction, salary) : 0;
    if (bonus === null || deduction === null || !Number.isFinite(baseAmount) || baseAmount < 0) return null;
    const payableCents = Math.round(baseAmount * 100) + Math.round(bonus * 100) - Math.round(deduction * 100);
    if (!Number.isSafeInteger(payableCents) || payableCents < 0) return null;
    return { bonus, deduction, amount: Math.round(payableCents / 100) };
}

export function formatPayrollLateTime(minutes: number) {
    const hours = Math.floor(minutes / 60).toLocaleString();
    return `${minutes.toLocaleString()} min · ${hours} hr ${minutes % 60} min`;
}
