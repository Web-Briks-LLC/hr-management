import { apiSlice } from '../../api/apiSlice';
import type {
    IShiftProduction,
    IActiveOrderProductionProgress,
    IProductionStats,
    ICreateProductionLogInput,
    IUpdateProductionLogInput,
    ISubmitQCReviewInput,
    IProductionFilters,
    IActiveOrdersProgressFilters,
    ISanitizedProductionOrder,
    IOrderImageStatusResponse,
    IProductionWorkSession,
    IStaffPerformanceAnalytics,
    IStartWorkSessionInput,
    IFinishWorkSessionInput,
    ICancelWorkSessionInput,
    IFlagImageRevisionInput,
    IQcApproveImagesInput,
    IStaffEditedImagesResponse,
    IStaffEditedImagesFilters,
    ILiveWorkSessionsResponse,
    IProductionEditor,
    IPauseResumeSessionInput,
    IAdminFinishWorkSessionInput,
    IReassignWorkSessionInput,
    IMonthlyEditorReport,
} from '@/types/production.type';

interface ProductionLogsResponse {
    success: boolean;
    data: IShiftProduction[];
    meta: {
        total: number;
        page: number;
        totalPages: number;
    };
}

interface ActiveOrdersProgressResponse {
    success: boolean;
    data: IActiveOrderProductionProgress[];
}

interface ProductionStatsResponse {
    success: boolean;
    data: IProductionStats;
}

interface SingleProductionLogResponse {
    success: boolean;
    data: IShiftProduction;
    message?: string;
}

export interface IOrderTimelineWorkSession {
    _id: string;
    staffId:
        | {
              _id: string;
              staffId?: string;
              userId?: { name?: string; email?: string };
          }
        | string;
    imageNames: string[];
    imageCount: number;
    startTime: string;
    endTime?: string;
    durationSeconds?: number;
    status: 'active' | 'completed' | 'cancelled' | 'paused';
    completedSteps: string[];
    notes?: string;
}

export interface IOrderTimelineRevision {
    instruction: string;
    createdAt: string;
    createdBy?: { _id: string; name?: string; email?: string } | string;
    affectedImages: string[];
}

interface OrderTimelineResponse {
    success: boolean;
    data: {
        order: any;
        logs: IShiftProduction[];
        workSessions: IOrderTimelineWorkSession[];
        revisions: IOrderTimelineRevision[];
    };
}

interface SanitizedOrdersResponse {
    success: boolean;
    data: ISanitizedProductionOrder[];
}

interface OrderImagesResponse {
    success: boolean;
    data: IOrderImageStatusResponse;
}

interface ActiveSessionResponse {
    success: boolean;
    data: IProductionWorkSession | null;
    activeSessions?: IProductionWorkSession[];
}

interface HeldSessionsResponse {
    success: boolean;
    data: IProductionWorkSession[];
}

interface ProductionEditorsResponse {
    success: boolean;
    data: IProductionEditor[];
}

const SESSION_MUTATION_TAGS = [
    'ActiveWorkSession',
    'HeldWorkSessions',
    'LiveWorkSessions',
    'ProductionImages',
    'ProductionOrders',
    'Production',
    'ProductionStats',
    'StaffPerformance',
    { type: 'ActiveWorkSession', id: 'CURRENT' },
    { type: 'ProductionOrders', id: 'SANITIZED' },
    { type: 'ProductionOrders', id: 'LIST' },
] as const;

interface StaffAnalyticsResponse {
    success: boolean;
    data: IStaffPerformanceAnalytics;
}

export const productionApi = apiSlice.injectEndpoints({
    endpoints: (builder) => ({
        resolveDroppedImages: builder.mutation<{ data: { orderId: string; orderName: string; clientId: string; imageNames: string[] } }, { imageNames: string[] }>({
            query: (body) => ({ url: '/production/orders/resolve', method: 'POST', body }),
        }),
        getOrderActivity: builder.query<{ success: boolean; data: {
            events: Array<{ _id: string; action: string; createdAt: string; imageNames: string[];
                actorId?: { name?: string }; fromStaffId?: { staffId?: string; userId?: { name?: string } };
                toStaffId?: { staffId?: string; userId?: { name?: string } }; note?: string; completedSteps: string[] }>;
            total: number; page: number; totalPages: number; contributorCount: number;
        } }, { orderId: string; page?: number; limit?: number; imageName?: string }>({
            query: ({ orderId, ...params }) => ({ url: `/production/orders/${orderId}/activity`, params }),
            providesTags: ['ProductionImages', 'Production'],
        }),
        // --- Workstation Endpoints ---
        getSanitizedOrders: builder.query<
            SanitizedOrdersResponse,
            { search?: string; includeCompleted?: boolean; status?: string } | void
        >({
            query: (params) => ({
                url: '/production/orders/sanitized',
                params: params || {},
            }),
            providesTags: ['ProductionOrders', { type: 'ProductionOrders', id: 'SANITIZED' }],
        }),

        getOrderImages: builder.query<
            OrderImagesResponse,
            { orderId: string; status?: string; search?: string }
        >({
            query: ({ orderId, ...params }) => ({
                url: `/production/orders/${orderId}/images`,
                params,
            }),
            providesTags: (_result, _error, { orderId }) => [
                'ProductionImages',
                { type: 'ProductionImages', id: orderId },
            ],
        }),

        getActiveSession: builder.query<ActiveSessionResponse, void>({
            query: () => '/production/session/active',
            providesTags: ['ActiveWorkSession', { type: 'ActiveWorkSession', id: 'CURRENT' }],
        }),

        startWorkSession: builder.mutation<
            { success: boolean; message: string; data: any },
            IStartWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/start',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'ActiveWorkSession',
                'HeldWorkSessions',
                'LiveWorkSessions',
                'ProductionImages',
                'ProductionOrders',
                { type: 'ActiveWorkSession', id: 'CURRENT' },
                { type: 'ProductionOrders', id: 'SANITIZED' },
                { type: 'ProductionOrders', id: 'LIST' },
            ],
        }),

        finishWorkSession: builder.mutation<
            { success: boolean; message: string; data: any },
            IFinishWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/finish',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'ActiveWorkSession',
                'HeldWorkSessions',
                'LiveWorkSessions',
                'ProductionImages',
                'ProductionOrders',
                'Production',
                'ProductionStats',
                'StaffPerformance',
                { type: 'ActiveWorkSession', id: 'CURRENT' },
                { type: 'ProductionOrders', id: 'SANITIZED' },
                { type: 'ProductionOrders', id: 'LIST' },
                { type: 'Production', id: 'LIST' },
                { type: 'ProductionStats', id: 'STATS' },
            ],
        }),

        cancelWorkSession: builder.mutation<
            { success: boolean; message: string },
            ICancelWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/cancel',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'ActiveWorkSession',
                'HeldWorkSessions',
                'LiveWorkSessions',
                'ProductionImages',
                'ProductionOrders',
                { type: 'ActiveWorkSession', id: 'CURRENT' },
                { type: 'ProductionOrders', id: 'SANITIZED' },
            ],
        }),

        getHeldWorkSessions: builder.query<HeldSessionsResponse, void>({
            query: () => '/production/session/held',
            providesTags: ['HeldWorkSessions'],
        }),

        pauseWorkSession: builder.mutation<
            { success: boolean; message: string; data: IProductionWorkSession },
            IPauseResumeSessionInput
        >({
            query: (body) => ({
                url: '/production/session/pause',
                method: 'POST',
                body,
            }),
            invalidatesTags: [...SESSION_MUTATION_TAGS],
        }),

        resumeWorkSession: builder.mutation<
            { success: boolean; message: string; data: IProductionWorkSession },
            IPauseResumeSessionInput
        >({
            query: (body) => ({
                url: '/production/session/resume',
                method: 'POST',
                body,
            }),
            invalidatesTags: [...SESSION_MUTATION_TAGS],
        }),

        getLiveWorkSessions: builder.query<
            ILiveWorkSessionsResponse,
            { shiftId?: string } | void
        >({
            query: (arg) =>
                arg?.shiftId
                    ? `/production/sessions/live?shiftId=${encodeURIComponent(arg.shiftId)}`
                    : '/production/sessions/live',
            providesTags: ['LiveWorkSessions'],
        }),

        getMonthlyEditorReport: builder.query<
            { success: boolean; data: IMonthlyEditorReport },
            { month: number; year: number; staffId?: string }
        >({
            query: (params) => ({ url: '/production/reports/monthly', params }),
            providesTags: ['StaffPerformance'],
        }),

        getProductionEditors: builder.query<ProductionEditorsResponse, void>({
            query: () => '/production/editors',
            providesTags: ['ProductionEditors'],
        }),

        adminCancelWorkSession: builder.mutation<
            { success: boolean; message: string },
            ICancelWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/admin-cancel',
                method: 'POST',
                body,
            }),
            invalidatesTags: [...SESSION_MUTATION_TAGS],
        }),

        adminFinishWorkSession: builder.mutation<
            { success: boolean; message: string; data: any },
            IAdminFinishWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/admin-finish',
                method: 'POST',
                body,
            }),
            invalidatesTags: [...SESSION_MUTATION_TAGS],
        }),

        reassignWorkSession: builder.mutation<
            { success: boolean; message: string; data: any; previousDurationSeconds: number },
            IReassignWorkSessionInput
        >({
            query: (body) => ({
                url: '/production/session/reassign',
                method: 'POST',
                body,
            }),
            invalidatesTags: [...SESSION_MUTATION_TAGS],
        }),

        flagImageRevision: builder.mutation<
            { success: boolean; message: string },
            IFlagImageRevisionInput
        >({
            query: (body) => ({
                url: '/production/images/revision',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'ProductionImages',
                'ProductionOrders',
                { type: 'ProductionOrders', id: 'SANITIZED' },
                { type: 'ProductionOrders', id: 'LIST' },
            ],
        }),

        qcApproveImages: builder.mutation<
            { success: boolean; message: string; data: { approvedCount: number; orderCompleted: boolean } },
            IQcApproveImagesInput
        >({
            query: (body) => ({
                url: '/production/images/qc-approve',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'ProductionImages',
                'ProductionOrders',
                { type: 'ProductionOrders', id: 'SANITIZED' },
                { type: 'ProductionOrders', id: 'LIST' },
            ],
        }),

        getStaffPerformanceAnalytics: builder.query<
            StaffAnalyticsResponse,
            {
                startDate?: string;
                endDate?: string;
                month?: number;
                year?: number;
                staffId?: string;
                shiftId?: string;
                branchId?: string;
                filterType?: string;
            } | void
        >({
            query: (params) => ({
                url: '/production/analytics/staff',
                params: params || {},
            }),
            providesTags: ['StaffPerformance', { type: 'StaffPerformance', id: 'ANALYTICS' }],
        }),

        // --- Existing Shift & Overview Endpoints ---
        getProductionLogs: builder.query<ProductionLogsResponse, IProductionFilters | void>({
            query: (params) => ({
                url: '/production',
                params: params || {},
            }),
            providesTags: (result) =>
                result?.data
                    ? [
                          ...result.data.map(({ _id }) => ({
                              type: 'Production' as const,
                              id: _id,
                          })),
                          'Production',
                          { type: 'Production', id: 'LIST' },
                      ]
                    : ['Production', { type: 'Production', id: 'LIST' }],
        }),

        getActiveOrdersProgress: builder.query<
            ActiveOrdersProgressResponse,
            IActiveOrdersProgressFilters | void
        >({
            query: (params) => ({
                url: '/production/active-orders',
                params: params || {},
            }),
            providesTags: ['ProductionOrders', { type: 'ProductionOrders', id: 'LIST' }],
        }),

        getOrderTimeline: builder.query<OrderTimelineResponse, string>({
            query: (orderId) => `/production/order/${orderId}/timeline`,
            providesTags: (_result, _error, orderId) => [
                'Production',
                { type: 'Production', id: `TIMELINE_${orderId}` },
            ],
        }),

        getProductionStats: builder.query<
            ProductionStatsResponse,
            {
                startDate?: string;
                endDate?: string;
                branchId?: string;
                filterType?: string;
                month?: number;
                year?: number;
            } | void
        >({
            query: (params) => ({
                url: '/production/stats',
                params: params || {},
            }),
            providesTags: ['ProductionStats', { type: 'ProductionStats', id: 'STATS' }, { type: 'ProductionStats', id: 'LIST' }],
        }),

        createProductionLog: builder.mutation<
            SingleProductionLogResponse,
            ICreateProductionLogInput
        >({
            query: (body) => ({
                url: '/production',
                method: 'POST',
                body,
            }),
            invalidatesTags: [
                'Production',
                'ProductionOrders',
                'ProductionStats',
                { type: 'Production', id: 'LIST' },
                { type: 'ProductionOrders', id: 'LIST' },
                { type: 'ProductionStats', id: 'STATS' },
                { type: 'Order', id: 'LIST' },
            ],
        }),

        updateProductionLog: builder.mutation<
            SingleProductionLogResponse,
            { id: string; data: IUpdateProductionLogInput }
        >({
            query: ({ id, data }) => ({
                url: `/production/${id}`,
                method: 'PATCH',
                body: data,
            }),
            invalidatesTags: (_result, _error, { id }) => [
                'Production',
                'ProductionOrders',
                'ProductionStats',
                { type: 'Production', id },
                { type: 'Production', id: 'LIST' },
                { type: 'ProductionOrders', id: 'LIST' },
                { type: 'ProductionStats', id: 'STATS' },
                { type: 'Order', id: 'LIST' },
            ],
        }),

        submitQCReview: builder.mutation<
            SingleProductionLogResponse,
            { id: string; data: ISubmitQCReviewInput }
        >({
            query: ({ id, data }) => ({
                url: `/production/${id}/qc`,
                method: 'POST',
                body: data,
            }),

            invalidatesTags: (_result, _error, { id }) => [
                'Production',
                'ProductionOrders',
                'ProductionStats',
                { type: 'Production', id },
                { type: 'Production', id: 'LIST' },
                { type: 'ProductionOrders', id: 'LIST' },
                { type: 'ProductionStats', id: 'STATS' },
                { type: 'Order', id: 'LIST' },
            ],
        }),

        deleteProductionLog: builder.mutation<{ success: boolean; message: string }, string>({
            query: (id) => ({
                url: `/production/${id}`,
                method: 'DELETE',
            }),
            invalidatesTags: [
                'Production',
                'ProductionOrders',
                'ProductionStats',
                { type: 'Production', id: 'LIST' },
                { type: 'ProductionOrders', id: 'LIST' },
                { type: 'ProductionStats', id: 'STATS' },
                { type: 'Order', id: 'LIST' },
            ],
        }),
        getStaffEditedImages: builder.query<
            IStaffEditedImagesResponse,
            IStaffEditedImagesFilters | void
        >({
            query: (params) => ({
                url: '/production/staff-images',
                params: params || {},
            }),
            providesTags: ['ProductionImages', { type: 'ProductionImages', id: 'STAFF_LIST' }],
        }),
    }),
});

export const {
    useResolveDroppedImagesMutation,
    useGetOrderActivityQuery,
    useGetSanitizedOrdersQuery,
    useGetOrderImagesQuery,
    useGetActiveSessionQuery,
    useGetHeldWorkSessionsQuery,
    useStartWorkSessionMutation,
    useFinishWorkSessionMutation,
    useCancelWorkSessionMutation,
    usePauseWorkSessionMutation,
    useResumeWorkSessionMutation,
    useGetLiveWorkSessionsQuery,
    useGetProductionEditorsQuery,
    useGetMonthlyEditorReportQuery,
    useAdminCancelWorkSessionMutation,
    useAdminFinishWorkSessionMutation,
    useReassignWorkSessionMutation,
    useFlagImageRevisionMutation,
    useQcApproveImagesMutation,
    useGetStaffPerformanceAnalyticsQuery,
    useGetStaffEditedImagesQuery,
    useGetProductionLogsQuery,
    useGetActiveOrdersProgressQuery,
    useGetOrderTimelineQuery,
    useGetProductionStatsQuery,
    useCreateProductionLogMutation,
    useUpdateProductionLogMutation,
    useSubmitQCReviewMutation,
    useDeleteProductionLogMutation,
} = productionApi;

