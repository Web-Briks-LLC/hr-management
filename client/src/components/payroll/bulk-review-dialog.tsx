import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, AlertTriangle } from 'lucide-react';

interface BulkReviewDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    payments: {
        staffId: string;
        staffName: string;
        deductionDays: number;
        deductionAmount: number;
        payableAmount: number | null;
        bonus: number;
        manualDeduction: number;
        bonusDays?: string;
        manualDeductionDays?: string;
    }[];
    totalAmount: number | null;
    month: string;
    onConfirm: () => Promise<void>;
    isProcessing: boolean;
}

export default function BulkReviewDialog({
    open,
    onOpenChange,
    payments,
    totalAmount,
    month,
    onConfirm,
    isProcessing,
}: BulkReviewDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[500px]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-xl">
                        <AlertTriangle className="h-5 w-5 text-yellow-600" />
                        Confirm Bulk Payment
                    </DialogTitle>
                    <DialogDescription className="pt-2">
                        You are about to process salary payments for{' '}
                        <span className="font-semibold text-foreground">
                            {payments.length} staff members
                        </span>
                        .
                    </DialogDescription>
                </DialogHeader>

                <div className="py-4 space-y-3">
                    <div className="flex justify-between items-center p-3 bg-muted rounded-md border">
                        <span className="text-sm font-medium text-muted-foreground">
                            Total Payable Amount
                        </span>
                        <span className="text-2xl font-bold text-primary">
                            {totalAmount === null ? "—" : `৳ ${totalAmount.toLocaleString()}`}
                        </span>
                    </div>

                    <div className="max-h-[40vh] overflow-auto rounded-md border">
                        <table className="w-full text-sm">
                            <thead className="sticky top-0 bg-muted">
                                <tr>
                                    <th scope="col" className="px-3 py-2 text-left">Staff</th>
                                    <th scope="col" className="px-3 py-2 text-right">Automatic deduction</th>
                                    <th scope="col" className="px-3 py-2 text-right">Payable</th>
                                </tr>
                            </thead>
                            <tbody>
                                {payments.map((row) => (
                                    <tr key={row.staffId} className="border-t">
                                        <th scope="row" className="px-3 py-2 text-left font-medium">
                                            {row.staffName}
                                            {row.bonus > 0 && (
                                                <div className="font-normal text-muted-foreground">
                                                    Bonus{row.bonusDays ? ` (${row.bonusDays} days)` : ""} +৳ {row.bonus.toLocaleString()}
                                                </div>
                                            )}
                                            {row.manualDeduction > 0 && (
                                                <div className="font-normal text-muted-foreground">
                                                    Manual deduction{row.manualDeductionDays ? ` (${row.manualDeductionDays} days)` : ""} −৳ {row.manualDeduction.toLocaleString()}
                                                </div>
                                            )}
                                        </th>
                                        <td className="px-3 py-2 text-right tabular-nums">
                                            {row.deductionDays} {row.deductionDays === 1 ? "day" : "days"}<br />
                                            ৳ {row.deductionAmount.toLocaleString()}
                                        </td>
                                        <td className="px-3 py-2 text-right tabular-nums">
                                            {row.payableAmount === null ? "Review adjustment" : `৳ ${row.payableAmount.toLocaleString()}`}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Please review all amounts before confirming. This action
                        will record payments for the month of{' '}
                        <span className="font-medium text-foreground">
                            {new Date(month).toLocaleString('default', {
                                month: 'long',
                                year: 'numeric',
                            })}
                        </span>
                        .
                    </p>
                </div>

                <DialogFooter>
                    <Button
                        variant="outline"
                        onClick={() => onOpenChange(false)}
                        disabled={isProcessing}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={onConfirm}
                        disabled={isProcessing || payments.length === 0 || totalAmount === null}
                        className="bg-green-600 hover:bg-green-700 min-w-[140px]"
                    >
                        {isProcessing ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Processing...
                            </>
                        ) : (
                            'Confirm & Pay'
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
