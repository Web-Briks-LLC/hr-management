import { useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { useProcessPaymentMutation } from "@/redux/features/payroll/payrollApi";
import { useSession } from "@/lib/auth-client";
import {
    calculateAdjustedSalary,
    formatPayrollLateTime,
    salaryAdjustmentAmount,
    type PayrollAdjustmentInput,
    type SalaryAdjustment,
} from "@/lib/payroll-adjustments";
import type { IPayrollItem } from "@/types/payroll.type";
import { Loader2, Save } from "lucide-react";

interface EditSalaryDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    staffId: string;
    staffName: string;
    month: string;
    baseAmount: number;
    salaryDetails: Pick<IPayrollItem,
        "salary" | "absent" | "unemployedDays" | "deductionDays" | "deductionAmount" |
        "late" | "lateMinutes" | "lateDaysWithoutMinutes">;
    mode?: "pay" | "edit";
    initialAdjustment?: SalaryAdjustment;
    onSave?: (data: SalaryAdjustment) => void;
}

function AdjustmentField({ id, label, input, onChange, salary }: {
    id: string;
    label: string;
    input: PayrollAdjustmentInput;
    onChange: (input: PayrollAdjustmentInput) => void;
    salary: number;
}) {
    const amount = salaryAdjustmentAmount(input, salary);
    return (
        <div className="grid gap-2">
            <Label htmlFor={id}>{label}</Label>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <select
                    aria-label={`${label} unit`}
                    className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                    value={input.unit}
                    onChange={(e) => {
                        const unit = e.target.value === "days" ? "days" : "amount";
                        onChange({ unit, value: "" });
                    }}
                >
                    <option value="amount">Amount (৳)</option>
                    <option value="days">Salary days</option>
                </select>
                <Input
                    id={id}
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={input.value}
                    onChange={(e) => onChange({ ...input, value: e.target.value })}
                    aria-describedby={input.unit === "days" ? `${id}-calculated-amount` : undefined}
                    placeholder="0"
                />
            </div>
            {input.unit === "days" && (
                <p id={`${id}-calculated-amount`} className="text-sm text-muted-foreground">
                    {amount === null ? "Enter a valid number of days." : `Calculated amount · ৳ ${amount.toLocaleString()}`}
                </p>
            )}
        </div>
    );
}

export default function EditSalaryDialog({
    open,
    onOpenChange,
    staffId,
    staffName,
    month,
    baseAmount,
    salaryDetails,
    mode = "pay",
    initialAdjustment,
    onSave,
}: EditSalaryDialogProps) {
    const { data: session } = useSession();
    const [bonus, setBonus] = useState<PayrollAdjustmentInput>(
        initialAdjustment?.bonus ?? { unit: "amount", value: "" },
    );
    const [deduction, setDeduction] = useState<PayrollAdjustmentInput>(
        initialAdjustment?.deduction ?? { unit: "amount", value: "" },
    );
    const [note, setNote] = useState(initialAdjustment?.note ?? "");
    const [paymentMethod, setPaymentMethod] = useState("cash");
    const [editedBase, setEditedBase] = useState<string>();
    const [isBaseEditable, setIsBaseEditable] = useState(false);

    const [processPayment, { isLoading }] = useProcessPaymentMutation();

    const localBaseAmount = editedBase ?? String(baseAmount || 0);
    const base = Number(localBaseAmount);
    const payment = calculateAdjustedSalary(salaryDetails.salary, base, { bonus, deduction });

    const handleSave = () => {
        if (onSave && payment) {
            onSave({ baseAmount: base, bonus, deduction, note: note.trim() });
            onOpenChange(false);
            toast.success("Changes Saved", {
                description:
                    "Salary adjustments have been saved for bulk payment.",
            });
        }
    };

    const handlePayment = async () => {
        if (!payment) return;
        try {
            await processPayment({
                staffId,
                month,
                amount: payment.amount,
                paymentMethod,
                paymentType: "salary",
                note,
                bonus: payment.bonus,
                deduction: payment.deduction,
                createdBy: session?.user?.id || "",
            }).unwrap();

            toast.success("Payment Successful", {
                description: `Salary paid to ${staffName}`,
            });
            onOpenChange(false);
        } catch (error) {
            toast.error("Payment Failed", {
                description: (error as { data?: { message?: string } })?.data?.message ||
                    "Could not process payment",
            });
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle>
                        {mode === "edit"
                            ? "Edit Payment"
                            : "Review & Process Payment"}
                    </DialogTitle>
                    <DialogDescription>
                        Review and adjust salary for{" "}
                        <span className="font-semibold">{staffName}</span>.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid max-h-[65vh] gap-4 overflow-y-auto px-1 py-2">
                    <section className="space-y-2 rounded-md border bg-muted/40 p-3" aria-label="Salary calculation">
                        <dl className="grid gap-2 text-sm">
                            <div className="flex justify-between gap-3">
                                <dt>Monthly salary</dt>
                                <dd className="tabular-nums">৳ {salaryDetails.salary.toLocaleString()}</dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt>Automatic deduction</dt>
                                <dd className="text-right font-medium tabular-nums">
                                    {salaryDetails.deductionDays} {salaryDetails.deductionDays === 1 ? "day" : "days"} · ৳ {salaryDetails.deductionAmount.toLocaleString()}
                                </dd>
                            </div>
                            <div className="flex justify-between gap-3">
                                <dt className="text-muted-foreground">Absent / outside employment</dt>
                                <dd className="tabular-nums">{salaryDetails.absent} / {salaryDetails.unemployedDays} days</dd>
                            </div>
                            {salaryDetails.absent + salaryDetails.unemployedDays > salaryDetails.deductionDays && (
                                <div className="flex justify-between gap-3 text-muted-foreground">
                                    <dt>Deduction limit</dt>
                                    <dd>30 days</dd>
                                </div>
                            )}
                            <div className="flex justify-between gap-3">
                                <dt>Late arrivals</dt>
                                <dd className="text-right tabular-nums">
                                    {salaryDetails.late} {salaryDetails.late === 1 ? "day" : "days"} · {formatPayrollLateTime(salaryDetails.lateMinutes)}
                                </dd>
                            </div>
                        </dl>
                        {salaryDetails.lateDaysWithoutMinutes > 0 && (
                            <p className="text-sm text-muted-foreground">
                                Late minutes are missing for {salaryDetails.lateDaysWithoutMinutes} {salaryDetails.lateDaysWithoutMinutes === 1 ? "day" : "days"}.
                            </p>
                        )}
                        <p className="text-sm text-muted-foreground">Automatic salary deduction for late arrivals is ৳ 0.</p>
                    </section>
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="base" className="text-right">
                            Base payable
                        </Label>
                        <div className="col-span-3 flex items-center gap-2">
                            <Input
                                id="base"
                                type="number"
                                value={localBaseAmount}
                                onChange={(e) =>
                                    setEditedBase(e.target.value)
                                }
                                disabled={!isBaseEditable}
                                className={!isBaseEditable ? "bg-muted" : ""}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-10 w-10 shrink-0"
                                onClick={() =>
                                    setIsBaseEditable(!isBaseEditable)
                                }
                                title="Edit Base Salary"
                            >
                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    width="16"
                                    height="16"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="lucide lucide-pencil"
                                >
                                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                    <path d="m15 5 4 4" />
                                </svg>
                            </Button>
                        </div>
                    </div>
                    <AdjustmentField
                        id="bonus"
                        label="Bonus"
                        input={bonus}
                        onChange={setBonus}
                        salary={salaryDetails.salary}
                    />
                    <AdjustmentField
                        id="deduction"
                        label="Manual deduction"
                        input={deduction}
                        onChange={setDeduction}
                        salary={salaryDetails.salary}
                    />
                    {(bonus.unit === "days" || deduction.unit === "days") && (
                        <p className="text-sm text-muted-foreground">
                            One salary day is monthly salary ÷ 30.
                        </p>
                    )}
                    <div className="flex justify-between gap-3 border-t pt-3 font-bold">
                        <span>Total payable</span>
                        <output id="total" className="text-right tabular-nums">
                            {payment ? `৳ ${payment.amount.toLocaleString()}` : "—"}
                        </output>
                    </div>
                    {!payment && (
                        <p role="alert" className="text-sm text-destructive">
                            Enter valid non-negative amounts. The manual deduction cannot exceed the base payable plus bonus.
                        </p>
                    )}
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="method" className="text-right">
                            Method
                        </Label>
                        <Select
                            value={paymentMethod}
                            onValueChange={setPaymentMethod}
                        >
                            <SelectTrigger className="col-span-3">
                                <SelectValue placeholder="Payment Method" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="cash">Cash</SelectItem>
                                <SelectItem value="bank_transfer">
                                    Bank Transfer
                                </SelectItem>
                                <SelectItem value="mobile_banking">
                                    Mobile Banking
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label htmlFor="note" className="text-right">
                            Note
                        </Label>
                        <Input
                            id="note"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="col-span-3"
                            placeholder="Optional note..."
                        />
                    </div>
                </div>
                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        disabled={isLoading}
                    >
                        Cancel
                    </Button>
                    {onSave && (
                        <Button
                            variant="secondary"
                            onClick={handleSave}
                            disabled={isLoading || !payment}
                            className=""
                        >
                            <Save className="h-4 w-4" />
                            Save
                        </Button>
                    )}
                    <Button onClick={handlePayment} disabled={isLoading || !payment}>
                        {isLoading && (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        )}
                        Confirm Payment
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
