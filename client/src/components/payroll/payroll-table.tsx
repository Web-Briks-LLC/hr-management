import { Fragment, useId, useMemo, useState } from "react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Banknote,
  CalendarDays,
  ChevronDown,
  Loader2,
  MoreHorizontal,
  RefreshCcw,
  Search,
  X,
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
  canWrite: boolean;
  isLocked?: boolean;
  branchId?: string;
}

const formatTaka = (value: number | undefined) =>
  value === undefined ? "—" : `৳ ${value.toLocaleString()}`;

const fullTableColumn = "hidden @min-[860px]:table-cell";

export default function PayrollTable({
  data,
  month,
  isSelectMode,
  canWrite,
  isLocked = false,
  branchId,
}: PayrollTableProps) {
  const { data: session } = useSession();
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedStaffId, setExpandedStaffId] = useState<string | null>(null);
  const detailsPrefix = useId();
  const canChangePayroll = canWrite && !isLocked;
  const showSelection = isSelectMode && canChangePayroll;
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

  const query = searchQuery.trim().toLowerCase();
  const filteredData = data.filter((row) => {
    const paid = row.status === "paid";
    const matchesStatus = statusFilter === "all" || (statusFilter === "paid" ? paid : !paid);
    return matchesStatus && (!query || [row.name, row.staffId, row.designation]
      .some((value) => value?.toLowerCase().includes(query)));
  });

  const visibleUnpaidIds = filteredData.filter((row) => row.status !== "paid").map((row) => row._id);
  const visibleSelectedCount = visibleUnpaidIds.filter((id) => selectedStaffIds.includes(id)).length;
  const allVisibleSelected = visibleUnpaidIds.length > 0 && visibleSelectedCount === visibleUnpaidIds.length;

  const toggleSelectAll = () => {
    setSelectedStaffIds((selected) => allVisibleSelected
      ? selected.filter((id) => !visibleUnpaidIds.includes(id))
      : [...new Set([...selected, ...visibleUnpaidIds])]);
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
    if (!showSelection || hasInvalidPayment || !selectedPayments.length) return;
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

  const filtered = Boolean(query) || statusFilter !== "all";
  const clearFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
  };

  return (
    <div className="@container min-w-0">
      <div className="rounded-lg border bg-background">
        <div className="flex flex-col gap-3 border-b p-3 sm:p-4 @min-[585px]:flex-row @min-[585px]:items-center">
          <div className="relative min-w-0 flex-1 @min-[585px]:max-w-sm">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search payroll staff"
              placeholder="Search by name, staff ID or role"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="h-10 pl-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label="Payment status" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="paid">Paid</SelectItem>
              </SelectContent>
            </Select>
            {filtered && (
              <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                <X aria-hidden />
                Clear filters
              </Button>
            )}
          </div>
          <p className="text-sm tabular-nums text-muted-foreground @min-[585px]:ml-auto" role="status">
            {filtered ? `${filteredData.length} of ${data.length}` : data.length} staff
          </p>
        </div>

        {showSelection && selectedStaff.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 p-3 sm:px-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" role="status">
              <span className="font-medium">{selectedStaff.length} selected</span>
              <span className="tabular-nums text-muted-foreground">
                {hasInvalidPayment ? "Review adjustments" : `${formatTaka(totalPayableWithAdjustments ?? undefined)} payable`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" size="sm" disabled={isBulkPaying} onClick={() => setSelectedStaffIds([])}>
                Clear selection
              </Button>
              <Button type="button" size="sm" onClick={() => setBulkReviewOpen(true)} disabled={isBulkPaying}>
                Review &amp; pay
              </Button>
            </div>
          </div>
        )}

        <Table className="table-fixed @min-[860px]:table-auto">
          <TableCaption className="sr-only">Monthly staff salaries and attendance</TableCaption>
          <TableHeader className="bg-muted/40">
            <TableRow className="hover:bg-transparent">
              {showSelection && (
                <TableHead scope="col" className="w-10 pl-3">
                  <Checkbox
                    checked={allVisibleSelected ? true : visibleSelectedCount > 0 ? "indeterminate" : false}
                    onCheckedChange={toggleSelectAll}
                    aria-label="Select all visible unpaid staff"
                    disabled={visibleUnpaidIds.length === 0 || isBulkPaying}
                  />
                </TableHead>
              )}
              <TableHead scope="col" className="px-3">Staff</TableHead>
              <TableHead scope="col" className={fullTableColumn}>Attendance</TableHead>
              <TableHead scope="col" className={fullTableColumn}>Late arrivals</TableHead>
              <TableHead scope="col" className={cn(fullTableColumn, "text-right")}>Automatic deduction</TableHead>
              <TableHead scope="col" className="w-[34%] text-right @min-[860px]:w-auto">Payment</TableHead>
              <TableHead scope="col" className="w-12 pr-3 text-right @min-[860px]:w-28">
                <span className="sr-only @min-[860px]:not-sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={showSelection ? 7 : 6} className="h-28 whitespace-normal text-center">
                  <div className="font-medium">{filtered ? "No matching staff" : "No payroll data for this month"}</div>
                  {filtered && (
                    <Button type="button" variant="link" onClick={clearFilters}>Clear filters</Button>
                  )}
                </TableCell>
              </TableRow>
            )}
            {filteredData.map((row) => {
              const name = row.name || row.staffId;
              const paid = row.status === "paid";
              const selected = showSelection && selectedStaffIds.includes(row._id);
              const expanded = expandedStaffId === row._id;
              const detailsId = `${detailsPrefix}-${row._id}`;
              const payment = paymentFor(row);
              const finalAmount = paid ? row.paidAmount : payment?.amount;
              const isProcessing = processingId === row._id;
              const shift = row.calendar?.find((day) => day.shiftStart && day.shiftEnd);
              const details = [
                {
                  label: "Attendance",
                  content: (
                    <>
                      <div>{row.present} of {row.workDays} present</div>
                      <div className="text-muted-foreground">{row.absent} absent</div>
                    </>
                  ),
                },
                {
                  label: "Late arrivals",
                  content: (
                    <>
                      <div>{row.late} {row.late === 1 ? "day" : "days"}</div>
                      <div className="text-muted-foreground">{formatPayrollLateTime(row.lateMinutes)}</div>
                      {row.lateDaysWithoutMinutes > 0 && (
                        <div className="text-muted-foreground">
                          Minutes missing for {row.lateDaysWithoutMinutes} {row.lateDaysWithoutMinutes === 1 ? "day" : "days"}
                        </div>
                      )}
                    </>
                  ),
                },
                {
                  label: "Automatic deduction",
                  content: (
                    <>
                      <div>{formatTaka(row.deductionAmount)}</div>
                      <div className="text-muted-foreground">
                        {row.deductionDays} {row.deductionDays === 1 ? "day" : "days"}
                      </div>
                    </>
                  ),
                },
              ];
              const staffInfo = (
                <span className="block min-w-0 text-left">
                  <span className="block break-words font-medium">{name}</span>
                  <span className="block break-words text-xs text-muted-foreground">
                    {[row.staffId, row.designation].filter(Boolean).join(" · ")}
                  </span>
                  {shift && <span className="hidden text-xs text-muted-foreground @min-[860px]:block">{shift.shiftStart}–{shift.shiftEnd}</span>}
                </span>
              );

              return (
                <Fragment key={row._id}>
                  <TableRow data-state={selected ? "selected" : undefined} className="align-top">
                    {showSelection && (
                      <TableCell className="pl-3">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={() => toggleSelect(row._id)}
                          aria-label={`Select ${name}`}
                          disabled={paid || isBulkPaying}
                        />
                      </TableCell>
                    )}
                    <TableCell className="px-3 py-3 whitespace-normal">
                      <div className="hidden @min-[860px]:block">{staffInfo}</div>
                      <Button
                        type="button"
                        variant="ghost"
                        aria-label={`${expanded ? "Hide" : "Show"} payroll details for ${name}`}
                        aria-expanded={expanded}
                        aria-controls={detailsId}
                        onClick={() => setExpandedStaffId(expanded ? null : row._id)}
                        className="h-auto min-h-10 w-full items-start justify-between gap-1 p-0 font-normal whitespace-normal hover:bg-transparent has-[>svg]:px-0 @min-[860px]:hidden"
                      >
                        {staffInfo}
                        <ChevronDown aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground", expanded && "rotate-180")} />
                      </Button>
                    </TableCell>
                    {details.map(({ label, content }) => (
                      <TableCell
                        key={label}
                        className={cn(fullTableColumn, "py-3 align-top tabular-nums whitespace-normal", label === "Automatic deduction" && "text-right")}
                      >
                        {content}
                      </TableCell>
                    ))}
                    <TableCell className="py-3 text-right align-top whitespace-normal">
                      <div className="break-words font-semibold tabular-nums">{formatTaka(finalAmount)}</div>
                      <Badge
                        variant={paid ? "secondary" : "outline"}
                        className={cn("mt-1", paid && "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300")}
                      >
                        {paid ? "Paid" : "Pending"}
                      </Badge>
                      <div className="mt-1 hidden text-xs tabular-nums text-muted-foreground @min-[860px]:block">
                        {formatTaka(row.salary)} salary · {formatTaka(row.perDaySalary)}/day
                      </div>
                      {!paid && payment && (payment.bonus > 0 || payment.deduction > 0) && (
                        <div className="mt-1 text-xs tabular-nums text-muted-foreground" aria-label="Manual adjustments">
                          {payment.bonus > 0 && <span className="block">+{formatTaka(payment.bonus)} bonus</span>}
                          {payment.deduction > 0 && <span className="block">−{formatTaka(payment.deduction)} manual</span>}
                        </div>
                      )}
                      {!paid && !payment && <div className="mt-1 text-xs text-destructive">Review adjustment</div>}
                    </TableCell>
                    <TableCell className="py-2 pr-2 text-right align-top @min-[860px]:pr-3">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${name}`} disabled={isProcessing}>
                            {isProcessing ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-44">
                          {canChangePayroll && !paid && (
                            <DropdownMenuItem onSelect={() => setEditParams({
                              open: true, staffId: row._id, staffName: name, mode: "pay",
                            })}>
                              <Banknote />
                              Review payment
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={!row.calendar?.length}
                            onSelect={() => setCalendarStaff({ id: row._id, name })}
                          >
                            <CalendarDays />
                            Attendance calendar
                          </DropdownMenuItem>
                          {canChangePayroll && (paid ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem variant="destructive" onSelect={() => handleUndoPayment(row)}>
                                <RefreshCcw />
                                Undo payment
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <DropdownMenuItem onSelect={() => setGraceParams({ open: true, staffId: row._id, staffName: name })}>
                              <CalendarDays />
                              Provide attendance grace
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                  <TableRow
                    id={detailsId}
                    className={cn("bg-muted/30 hover:bg-muted/30 @min-[860px]:hidden", !expanded && "hidden")}
                  >
                    <TableCell colSpan={showSelection ? 4 : 3} className="px-4 py-3 whitespace-normal">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm tabular-nums">
                        {details.map(({ label, content }) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-muted-foreground">{label}</dt>
                            <dd>{content}</dd>
                          </div>
                        ))}
                        <div>
                          <dt className="text-muted-foreground">Salary</dt>
                          <dd>{formatTaka(row.salary)}</dd>
                          <dd className="text-muted-foreground">{formatTaka(row.perDaySalary)}/day</dd>
                        </div>
                        {shift && (
                          <div>
                            <dt className="text-muted-foreground">Shift</dt>
                            <dd>{shift.shiftStart}–{shift.shiftEnd}</dd>
                          </div>
                        )}
                      </dl>
                    </TableCell>
                  </TableRow>
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <GraceDialog
        open={canChangePayroll && graceParams.open}
        onOpenChange={(open) => setGraceParams((p) => ({ ...p, open }))}
        staffId={graceParams.staffId}
        staffName={graceParams.staffName}
        month={month}
        branchId={branchId}
      />

      {canChangePayroll && editParams && editedStaff && (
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
        open={showSelection && bulkReviewOpen}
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
          readOnly={!canChangePayroll}
        />
      )}
    </div>
  );
}
