import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";
import { authClient, isStaffAccessError } from "@/lib/auth-client";

const baseQuery = fetchBaseQuery({
    baseUrl: `${process.env.NEXT_PUBLIC_APP_URL!}/api`,
    credentials: "include",
});

export const apiSlice = createApi({
    reducerPath: "api",
    baseQuery: async (args, api, options) => {
        const result = await baseQuery(args, api, options);
        if (result.error?.status === 403 && isStaffAccessError(result.error.data)) {
            authClient.$store.notify("$sessionSignal");
        }
        return result;
    },
    tagTypes: [
        "Staff",
        "User",
        "Shift",
        "Branch",
        "Department",
        "Designation",
        "Attendance",
        "ShiftAssignment",
        "ShiftOffDates",
        "Overtime",
        "Notification",
        "Invitation",
        "Expense",
        "ExpenseCategory",
        "Client",
        "Order",
        "Service",
        "ReturnFileFormat",
        "Earning",
        "Shareholder",
        "ProfitSummary",
        "Distribution",
        "Leave",
        "DebitPerson",
        "Debit",
        "DebitStats",
        "Notice",
        "ExternalBusiness",
        "ProfitTransfer",
        "TransferStats",
        "JobPosition",
        "JobApplication",
        "Payroll",
        "PayrollBankSettings",
        "PayrollLock",
        "WalletTransaction",
        "Policy",
        "PendingPolicy",
        "Asset",
        "AssetStats",
        "Production",
        "ProductionStats",
        "ProductionOrders",
        "ProductionImages",
        "ActiveWorkSession",
        "HeldWorkSessions",
        "LiveWorkSessions",
        "ProductionEditors",
        "StaffPerformance",
        "Permission",
    ],

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    endpoints: (_builder) => ({}),
});
