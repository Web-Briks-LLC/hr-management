import { useState, useMemo } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Ban,
  Banknote,
  Loader2,
  Pencil,
  RefreshCcw,
  Search,
  CalendarDays,
} from "lucide-react";
import GraceDialog from "./grace-dialog";
import EditSalaryDialog from "./edit-salary-dialog";
import BulkReviewDialog from "./bulk-review-dialog";
import AttendanceCalendar from "./attendance-calendar";
import {
  useBulkProcessPaymentMutation,
  useUndoPaymentMutation,
} from "@/redux/features/payroll/payrollApi";
import { useSession } from "@/lib/auth-client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { calculateAdjustedSalary, formatPayrollLateTime, type SalaryAdjustment } from "@/lib/payroll-adjustments";
import { IPayrollItem } from "@/types/payroll.type";

interface PayrollTableProps {
  data: IPayrollItem[];
  month: string;
  isSelectMode: boolean;
  isLocked?: boolean;
  branchId?: string;
}

export default function PayrollTable({
  data,
  month,
  isSelectMode,
  isLocked = false,
  branchId,
}: PayrollTableProps) {
  const { data: session } = useSession();
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [calendarStaff, setCalendarStaff] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Derive live calendar data from the current data prop (auto-updates on refetch)
  const liveCalendar = useMemo(() => {
    if (!calendarStaff) return null;
    const staff = data.find((s) => s._id === calendarStaff.id);
    return staff?.calendar || null;
  }, [calendarStaff, data]);

  // Local state to store adjustments before payment
  const [adjustments, setAdjustments] = useState<Record<string, SalaryAdjustment>>(
    {},
  );

  // Dialog States
  const [graceParams, setGraceParams] = useState<{
    open: boolean;
    staffId: string;
    staffName: string;
  }>({ open: false, staffId: "", staffName: "" });

  const [editParams, setEditParams] = useState<{
    open: boolean;
    staffId: string;
    staffName: string;
    mode: "pay" | "edit";
  } | null>(null);

  const [bulkReviewOpen, setBulkReviewOpen] = useState(false);

  const [bulkPay, { isLoading: isBulkPaying }] =
    useBulkProcessPaymentMutation();
  const [undoPayment] = useUndoPaymentMutation();

  // Filtered data by search
  const filteredData = useMemo(() => {
    if (!searchQuery.trim()) return data;
    const q = searchQuery.toLowerCase();
    return data.filter(
      (d) =>
        d.name?.toLowerCase().includes(q) ||
        d.designation?.toLowerCase().includes(q) ||
        d.staffId?.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  // Selection Logic
  const unpaidData = filteredData.filter((d) => d.status !== "paid");
  const isAllSelected =
    unpaidData.length > 0 &&
    unpaidData.every((d) => selectedStaffIds.includes(d._id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedStaffIds([]);
    } else {
      setSelectedStaffIds(unpaidData.map((d) => d._id));
    }
  };

  const toggleSelect = (id: string) => {
    if (selectedStaffIds.includes(id)) {
      setSelectedStaffIds((prev) => prev.filter((i) => i !== id));
    } else {
      setSelectedStaffIds((prev) => [...prev, id]);
    }
  };

  const handleSaveAdjustment = (id: string, adj: SalaryAdjustment) => {
    setAdjustments((prev) => ({
      ...prev,
      [id]: adj,
    }));
  };

  const handleUndoPayment = async (staff: IPayrollItem) => {
    setProcessingId(staff._id);
    try {
      await undoPayment({
        staffId: staff._id,
        month,
        paymentType: "salary",
        branchId: staff.branchId,
      }).unwrap();
      toast.success("Payment undone successfully");
    } catch (error) {
      toast.error((error as Error).message || "Failed to undo payment");
    } finally {
      setProcessingId(null);
    }
  };

  const paymentFor = (staff: IPayrollItem) => {
    const adjustment = adjustments[staff._id];
    return calculateAdjustedSalary(
      staff.salary, adjustment?.baseAmount ?? staff.payableSalary, adjustment,
    );
  };

  const selectedStaff = data.filter((row) =>
    selectedStaffIds.includes(row._id) && row.status !== "paid",
  );
  const selectedPayments = selectedStaff.map((staff) => {
    const adjustment = adjustments[staff._id];
    const payment = paymentFor(staff);
    return { staff, adjustment, payment };
  });
  const hasInvalidPayment = selectedPayments.some(({ payment }) => !payment);
  const totalPayableWithAdjustments = hasInvalidPayment ? null : selectedPayments.reduce(
    (sum, { payment }) => sum + (payment?.amount ?? 0), 0,
  );

  const handleBulkConfirm = async () => {
    if (hasInvalidPayment || !selectedPayments.length) return;
    const payments = selectedPayments.flatMap(({ staff, adjustment, payment }) =>
      payment ? [{ staffId: staff._id, ...payment, note: adjustment?.note ?? "" }] : [],
    );

    try {
      await bulkPay({
        month,
        paymentMethod: "cash",
        payments,
        paymentType: "salary",
        createdBy: session?.user?.id || "",
        branchId: selectedStaff[0]?.branchId,
      }).unwrap();

      toast.success("Bulk Payment Successful", {
        description: `Processed payments for ${payments.length} staff members.`,
      });
      setSelectedStaffIds([]);
      setBulkReviewOpen(false);
      setAdjustments({});
    } catch (error) {
      toast.error("Bulk Payment Failed", {
        description: (error as Error).message || "Failed to process payments",
      });
    }
  };

  const editedStaff = data.find((row) => row._id === editParams?.staffId);

  return (
    <div className="space-y-4">
      {/* Search Bar Simplified */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search staff..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9 h-10"
        />
      </div>

      {/* Bulk Action Bar Simplified */}
      {selectedStaff.length > 0 && isSelectMode && !isLocked && (
        <div className="bg-muted border rounded-lg p-3 flex items-center justify-between animate-in fade-in duration-300">
          <div className="text-sm font-semibold">
            {selectedStaff.length} staff selected
            <span className="mx-2 opacity-30">|</span>
            Payable:{" "}
            <span className="text-primary">
              {totalPayableWithAdjustments === null ? "—" : `৳ ${totalPayableWithAdjustments.toLocaleString()}`}
            </span>
          </div>
          <Button
            size="sm"
            onClick={() => setBulkReviewOpen(true)}
            disabled={isBulkPaying}
          >
            Review & Pay
          </Button>
        </div>
      )}

      <div className="border rounded-md overflow-hidden bg-background">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow className="hover:bg-transparent">
              {isSelectMode && (
                <TableHead className="w-[40px]">
                  <Checkbox
                    checked={isAllSelected}
                    onCheckedChange={toggleSelectAll}
                    aria-label="Select all"
                    disabled={isLocked}
                  />
                </TableHead>
              )}
              <TableHead className="py-3 font-semibold">Staff Info</TableHead>
              <TableHead className="text-center py-3 font-semibold">
                Work Days
              </TableHead>
              <TableHead className="text-center py-3 font-semibold">
                Present
              </TableHead>
              <TableHead className="text-center py-3 font-semibold">
                Absent
              </TableHead>
              <TableHead className="text-center py-3 font-semibold">
                Late
              </TableHead>
              <TableHead className="text-right py-3 font-semibold">
                Per Day
              </TableHead>
              <TableHead className="text-right py-3 font-semibold">
                Deducted
              </TableHead>
              <TableHead className="text-right py-3 font-semibold">
                Payable
              </TableHead>
              <TableHead className="text-center py-3 font-semibold">
                Action
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={isSelectMode ? 10 : 9}
                  className="h-24 text-center"
                >
                  {searchQuery
                    ? "No staff match your search."
                    : "No payroll data found for this month."}
                </TableCell>
              </TableRow>
            ) : (
              filteredData.map((row) => {
                const isPaid = row.status === "paid";
                const adj = adjustments[row._id];
                const payment = paymentFor(row);
                const hasAdjustment = payment &&
                  (payment.bonus > 0 || payment.deduction > 0 || adj?.baseAmount !== undefined && adj.baseAmount !== row.payableSalary);
                const finalAmount = isPaid ? row.paidAmount : payment?.amount;
                const isProcessing = processingId === row._id;

                return (
                  <TableRow
                    key={row._id}
                    className={cn(
                      "transition-colors hover:bg-muted/20",
                      selectedStaffIds.includes(row._id) ? "bg-muted/30" : "",
                    )}
                  >
                    {isSelectMode && (
                      <TableCell>
                        <Checkbox
                          checked={selectedStaffIds.includes(row._id)}
                          onCheckedChange={() => toggleSelect(row._id)}
                          disabled={isPaid || isLocked}
                        />
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.name}</span>
                        <span className="text-xs text-muted-foreground mt-0.5">
                          Shift: {row.calendar?.find(c => c.shiftStart && c.shiftEnd) 
                                   ? `${row.calendar.find(c => c.shiftStart && c.shiftEnd)!.shiftStart} - ${row.calendar.find(c => c.shiftStart && c.shiftEnd)!.shiftEnd}`
                                   : "No Shift Assigned"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      {row.workDays}
                    </TableCell>
                    <TableCell className="text-center text-green-600 font-medium">
                      {row.present}
                    </TableCell>
                    <TableCell className="text-center text-red-600 font-medium">
                      {row.absent}
                    </TableCell>
                    <TableCell className="text-center tabular-nums">
                      <div>{row.late} {row.late === 1 ? "day" : "days"}</div>
                      <div className="text-sm text-muted-foreground">{formatPayrollLateTime(row.lateMinutes)}</div>
                      {row.lateDaysWithoutMinutes > 0 && (
                        <div className="text-sm text-muted-foreground">
                          Minutes missing for {row.lateDaysWithoutMinutes}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {row.perDaySalary}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <div>{row.deductionDays} {row.deductionDays === 1 ? "day" : "days"}</div>
                      <div className="text-sm text-muted-foreground">৳ {row.deductionAmount.toLocaleString()}</div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-col items-end">
                        <span
                          className={cn(
                            "font-bold font-mono",
                            hasAdjustment ? "text-blue-600" : "",
                          )}
                        >
                          {finalAmount ?? "—"}
                        </span>
                        {hasAdjustment && payment && !isPaid && (
                          <span className="text-[10px] text-blue-500 font-mono">
                            {payment.bonus > 0 && `+${payment.bonus}`}
                            {payment.deduction > 0 && ` -${payment.deduction}`}
                          </span>
                        )}
                        <span className="text-[10px] text-muted-foreground">
                          / {row.salary}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-center">
                      <TooltipProvider delayDuration={200}>
                        <div className="flex justify-center items-center gap-1">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 p-0 hover:bg-muted"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCalendarStaff({
                                    id: row._id,
                                    name: row.name,
                                  });
                                }}
                              >
                                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>View Calendar</TooltipContent>
                          </Tooltip>

                          {!isPaid && !isLocked && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-blue-600 hover:bg-blue-50"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditParams({
                                      open: true,
                                      staffId: row._id,
                                      staffName: row.name,
                                      mode: "pay",
                                    });
                                  }}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Adjust Salary</TooltipContent>
                            </Tooltip>
                          )}

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 p-0 hover:bg-red-50 hover:text-red-600 text-muted-foreground"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setGraceParams({
                                    open: true,
                                    staffId: row._id,
                                    staffName: row.name,
                                  });
                                }}
                                disabled={isPaid || isLocked}
                              >
                                <Ban className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Provide Grace</TooltipContent>
                          </Tooltip>

                          {isPaid ? (
                            <div className="flex items-center ml-1">
                              <Badge
                                variant="outline"
                                className="h-6 px-1.5 text-[10px] gap-1 border-green-200 bg-green-50 text-green-700 font-semibold"
                              >
                                Paid
                              </Badge>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-muted-foreground hover:text-red-600 hover:bg-red-50 ml-1"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUndoPayment(row);
                                    }}
                                    disabled={isProcessing || isLocked}
                                  >
                                    {isProcessing ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <RefreshCcw className="h-4 w-4" />
                                    )}
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>Undo Payment</TooltipContent>
                              </Tooltip>
                            </div>
                          ) : (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 hover:bg-green-50 hover:text-green-600"
                                  disabled={isLocked}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditParams({
                                      open: true,
                                      staffId: row._id,
                                      staffName: row.name,
                                      mode: "pay",
                                    });
                                  }}
                                >
                                  <Banknote className="h-4 w-4 text-green-600" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Proceed to Pay</TooltipContent>
                            </Tooltip>
                          )}
                        </div>
                      </TooltipProvider>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <GraceDialog
        open={graceParams.open}
        onOpenChange={(open) => setGraceParams((p) => ({ ...p, open }))}
        staffId={graceParams.staffId}
        staffName={graceParams.staffName}
        month={month}
        branchId={branchId}
      />

      {editParams && editedStaff && (
        <EditSalaryDialog
          open={editParams.open}
          onOpenChange={(open) => !open && setEditParams(null)}
          staffId={editParams.staffId}
          staffName={editParams.staffName}
          month={month}
          baseAmount={adjustments[editedStaff._id]?.baseAmount ?? editedStaff.payableSalary}
          salaryDetails={editedStaff}
          mode={editParams.mode}
          initialAdjustment={adjustments[editParams.staffId]}
          onSave={
            editParams.mode === "pay"
              ? (data) => handleSaveAdjustment(editParams.staffId, data)
              : undefined
          }
        />
      )}

      <BulkReviewDialog
        open={bulkReviewOpen}
        onOpenChange={setBulkReviewOpen}
        payments={bulkReviewOpen ? selectedPayments.map(({ staff, payment, adjustment }) => ({
          staffName: staff.name || staff.staffId,
          staffId: staff._id,
          deductionDays: staff.deductionDays,
          deductionAmount: staff.deductionAmount,
          payableAmount: payment?.amount ?? null,
          bonus: payment?.bonus ?? 0,
          manualDeduction: payment?.deduction ?? 0,
          bonusDays: adjustment?.bonus.unit === "days" ? adjustment.bonus.value : undefined,
          manualDeductionDays: adjustment?.deduction.unit === "days" ? adjustment.deduction.value : undefined,
        })) : []}
        totalAmount={totalPayableWithAdjustments}
        month={month}
        onConfirm={handleBulkConfirm}
        isProcessing={isBulkPaying}
      />

      {calendarStaff && liveCalendar && (
        <AttendanceCalendar
          open={!!calendarStaff}
          onOpenChange={(open) => !open && setCalendarStaff(null)}
          staffId={calendarStaff.id}
          staffName={calendarStaff.name}
          calendar={liveCalendar}
          month={month}
          branchId={branchId}
        />
      )}
    </div>
  );
}
