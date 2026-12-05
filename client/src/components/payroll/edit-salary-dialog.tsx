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
import { Card, CardContent } from "@/components/ui/card";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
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
import { ChevronDown, Loader2, Pencil } from "lucide-react";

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
            <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-2">
                <Select
                    value={input.unit}
                    onValueChange={(value) => onChange({ unit: value === "days" ? "days" : "amount", value: "" })}
                >
                    <SelectTrigger aria-label={`${label} unit`} className="min-w-0">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="amount">Amount (৳)</SelectItem>
                        <SelectItem value="days">Salary days</SelectItem>
                    </SelectContent>
                </Select>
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
            <DialogContent className="max-h-[calc(100dvh-1.5rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-xl">
                <DialogHeader className="gap-1.5 border-b px-4 py-4 pr-12 text-left sm:px-6 sm:pr-12">
                    <DialogTitle>{mode === "edit" ? "Edit payment" : "Review salary payment"}</DialogTitle>
                    <DialogDescription className="break-words">{staffName}</DialogDescription>
                </DialogHeader>

                <ScrollArea type="auto" className="min-h-0">
                    <div className="grid gap-4 px-4 py-4 sm:px-6">
                        <Collapsible asChild>
                            <Card className="gap-0 bg-muted/30 py-0 shadow-none">
                                <CollapsibleTrigger asChild>
                                    <Button variant="ghost" className="group h-auto justify-between px-3 py-2.5">
                                        Salary breakdown
                                        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
                                    </Button>
                                </CollapsibleTrigger>
                                <CollapsibleContent>
                                    <Separator />
                                    <CardContent className="space-y-2 px-3 py-3">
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
                                        {salaryDetails.late > 0 && (
                                            <p className="text-sm text-muted-foreground">Late arrivals do not reduce this payment.</p>
                                        )}
                                    </CardContent>
                                </CollapsibleContent>
                            </Card>
                        </Collapsible>

                        <Card className="gap-2 px-3 py-2.5 shadow-none">
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                                {isBaseEditable ? (
                                    <Label htmlFor="base">Base payable (৳)</Label>
                                ) : (
                                    <span className="text-sm font-medium">Base payable</span>
                                )}
                                <div className="flex items-center gap-2">
                                    {!isBaseEditable && (
                                        <span className="font-semibold tabular-nums">
                                            ৳ {base.toLocaleString()}
                                        </span>
                                    )}
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-expanded={isBaseEditable}
                                        onClick={() => setIsBaseEditable((editable) => !editable)}
                                    >
                                        {!isBaseEditable && <Pencil aria-hidden="true" className="size-3.5" />}
                                        {isBaseEditable ? "Done" : "Edit"}
                                    </Button>
                                </div>
                            </div>
                            {isBaseEditable && (
                                <Input
                                    id="base"
                                    type="number"
                                    min="0"
                                    step="any"
                                    inputMode="decimal"
                                    value={localBaseAmount}
                                    onChange={(e) => setEditedBase(e.target.value)}
                                    autoFocus
                                />
                            )}
                        </Card>

                        <div className="grid items-start gap-4 sm:grid-cols-2">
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
                                <p className="text-sm text-muted-foreground sm:col-span-2">
                                    One salary day is monthly salary ÷ 30.
                                </p>
                            )}
                        </div>

                        <div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
                            <div className="grid gap-2">
                                <Label htmlFor="method">Payment method</Label>
                                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                                    <SelectTrigger id="method" className="w-full">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="cash">Cash</SelectItem>
                                        <SelectItem value="bank_transfer">Bank transfer</SelectItem>
                                        <SelectItem value="mobile_banking">Mobile banking</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="note">Note <span className="text-muted-foreground">(optional)</span></Label>
                                <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} />
                            </div>
                        </div>
                    </div>
                </ScrollArea>

                <div className="grid gap-3 border-t bg-muted/30 px-4 py-3 sm:px-6 sm:py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
                        <span>Total payable</span>
                        <output className="text-lg tabular-nums">
                            {payment ? `৳ ${payment.amount.toLocaleString()}` : "—"}
                        </output>
                    </div>
                    {!payment && (
                        <p role="alert" className="text-sm text-destructive">
                            Enter valid non-negative amounts. The manual deduction cannot exceed the base payable plus bonus.
                        </p>
                    )}
                    <DialogFooter className="grid grid-cols-2 sm:flex">
                        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
                            Cancel
                        </Button>
                        {onSave && (
                            <Button variant="outline" onClick={handleSave} disabled={isLoading || !payment}>
                                Save for bulk
                            </Button>
                        )}
                        <Button
                            className={onSave ? "col-span-2" : undefined}
                            onClick={handlePayment}
                            disabled={isLoading || !payment}
                        >
                            {isLoading && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                            {isLoading ? "Processing…" : "Confirm payment"}
                        </Button>
                    </DialogFooter>
                </div>
            </DialogContent>
        </Dialog>
    );
}
