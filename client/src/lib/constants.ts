import { OrderStatus, OrderPriority } from "@/types/order.type";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
    pending: "Pending",
    in_progress: "In Progress",
    quality_check: "Quality Check",
    revision: "Revision",
    ready_to_deliver: "Ready to Deliver",
    completed: "Completed",
    delivered: "Delivered",
    cancelled: "Cancelled",
};

export const ORDER_PRIORITY_LABELS: Record<OrderPriority, string> = {
    low: "Low",
    normal: "Normal",
    high: "High",
    urgent: "Urgent",
};

export const STATUS_TONE_CLASSES = {
    neutral: "bg-muted text-muted-foreground",
    success: "bg-status-success text-status-success-foreground",
    info: "bg-status-info text-status-info-foreground",
    warning: "bg-status-warning text-status-warning-foreground",
    danger: "bg-status-danger text-status-danger-foreground",
    review: "bg-status-review text-status-review-foreground",
};

export const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
    pending: STATUS_TONE_CLASSES.warning,
    in_progress: STATUS_TONE_CLASSES.info,
    quality_check: STATUS_TONE_CLASSES.review,
    revision: STATUS_TONE_CLASSES.warning,
    ready_to_deliver: STATUS_TONE_CLASSES.success,
    completed: STATUS_TONE_CLASSES.success,
    delivered: STATUS_TONE_CLASSES.success,
    cancelled: STATUS_TONE_CLASSES.danger,
};

export const ORDER_PRIORITY_COLORS: Record<OrderPriority, string> = {
    low: STATUS_TONE_CLASSES.neutral,
    normal: STATUS_TONE_CLASSES.info,
    high: STATUS_TONE_CLASSES.warning,
    urgent: STATUS_TONE_CLASSES.danger,
};

export const MONTH_OPTIONS = [
    { value: "1", label: "January" },
    { value: "2", label: "February" },
    { value: "3", label: "March" },
    { value: "4", label: "April" },
    { value: "5", label: "May" },
    { value: "6", label: "June" },
    { value: "7", label: "July" },
    { value: "8", label: "August" },
    { value: "9", label: "September" },
    { value: "10", label: "October" },
    { value: "11", label: "November" },
    { value: "12", label: "December" },
];

export const PER_PAGE_OPTIONS = [10, 25, 50, 100];

export const CLIENT_STATUS_OPTIONS = [
    { value: "active", label: "Active", color: STATUS_TONE_CLASSES.success },
    { value: "inactive", label: "Inactive", color: STATUS_TONE_CLASSES.neutral },
];

export const CURRENCY_OPTIONS = [
    { value: 'USD', label: 'US Dollar ($)' },
    { value: 'EUR', label: 'Euro (€)' },
    { value: 'GBP', label: 'British Pound (£)' },
    { value: 'AUD', label: 'Australian Dollar (A$)' },
    { value: 'CAD', label: 'Canadian Dollar (C$)' },
];
