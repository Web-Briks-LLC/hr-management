import { Role } from '../constants/role.js';
import StaffModel from '../models/staff.model.js';
import type { Request, Response } from 'express';
import productionService from '../services/production.service.js';
import OrderImageModel from '../models/order-image.model.js';
import OrderModel from '../models/order.model.js';
import { z } from 'zod';
import {
    createProductionLogSchema,
    updateProductionLogSchema,
    submitQCReviewSchema,
    startWorkSessionSchema,
    finishWorkSessionSchema,
    cancelWorkSessionSchema,
    sessionIdOnlySchema,
    adminFinishWorkSessionSchema,
    reassignWorkSessionSchema,
    flagImageRevisionSchema,
    qcApproveImagesSchema,
} from '../validators/production.validator.js';


export const resolveDroppedImages = async (req: Request, res: Response) => {
    const parsed = z.object({ imageNames: z.array(z.string().min(1)).min(1).max(1000) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: 'Choose image files to match' });
    const names = parsed.data.imageNames.filter((name) => !/^(?:thumbs\.db|desktop\.ini|\.ds_store)$/i.test(name));
    if (!names.length) return res.status(400).json({ message: 'Choose image files to match' });
    if (new Set(names).size !== names.length) return res.status(400).json({ message: 'Duplicate filenames in selection' });
    const images = await OrderImageModel.find({ imageName: { $in: names } }).select('imageName orderId').lean();
    const matched = new Map<string, Set<string>>();
    for (const image of images) {
        const orders = matched.get(image.imageName) || new Set<string>();
        orders.add(String(image.orderId));
        matched.set(image.imageName, orders);
    }
    const unmatched = names.filter((name) => !matched.has(name));
    const candidates = names.reduce<string[]>((ids, name) => ids.filter((id) => matched.get(name)?.has(id)), [...(matched.get(names[0]!) || [])]);
    if (unmatched.length || !candidates.length) {
        return res.status(409).json({ message: unmatched.length
            ? 'Some filenames are not registered to an order'
            : 'Selected files belong to different orders. Drop files from one order at a time.', unmatched });
    }
    const orders = await OrderModel.find({ _id: { $in: candidates } }).populate('clientId', 'clientId').select('orderName clientId status').lean();
    if (!orders.length) return res.status(404).json({ message: 'Order not found' });
    if (orders.length > 1) {
        return res.status(409).json({ message: 'These filenames match multiple orders. Choose the correct order.',
            candidates: orders.map((item) => ({ orderId: String(item._id), orderName: item.orderName, clientId: (item.clientId as any)?.clientId })) });
    }
    const order = orders[0]!;
    return res.json({ data: { orderId: String(order._id), orderName: order.orderName,
        clientId: (order.clientId as any)?.clientId, imageNames: names } });
};

export const createProductionLog = async (req: Request, res: Response) => {
    try {
        const validatedData = createProductionLogSchema.parse(req.body);
        const userId = req.user!.id;
        const userRole = req.user!.role;

        const result = await productionService.createProductionLog(
            validatedData as any,
            userId,
            userRole
        );

        return res.status(201).json({
            success: true,
            message: 'Production log created successfully',
            data: result,
        });
    } catch (error: any) {
        console.error('createProductionLog error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 500).json({
            success: false,
            message: error.message || 'Failed to create production log',
            errors: error.errors || undefined,
        });
    }
};

export const getAllProductionLogs = async (req: Request, res: Response) => {
    try {
        const filters = req.query;
        const userId = req.user!.id;
        const userRole = req.user!.role;

        const result = await productionService.getAllProductionLogs(
            filters as any,
            userId,
            userRole
        );

        return res.status(200).json({
            success: true,
            data: result.logs,
            meta: {
                total: result.total,
                page: result.page,
                totalPages: result.totalPages,
            },
        });
    } catch (error: any) {
        console.error('getAllProductionLogs error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve production logs',
        });
    }
};

export const getActiveOrdersProgress = async (req: Request, res: Response) => {
    try {
        const {
            branchId,
            search,
            status,
            filterType,
            month,
            year,
            startDate,
            endDate,
            sortBy,
            stage,
        } = req.query;

        const result = await productionService.getActiveOrdersProgress(
            branchId as string | undefined,
            search as string | undefined,
            {
                status: status as string | undefined,
                filterType: filterType as string | undefined,
                month: month ? parseInt(month as string) : undefined,
                year: year ? parseInt(year as string) : undefined,
                startDate: startDate as string | undefined,
                endDate: endDate as string | undefined,
                sortBy: sortBy as string | undefined,
                stage: stage as string | undefined,
            }
        );

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getActiveOrdersProgress error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve active orders progress',
        });
    }
};

export const getOrderTimelineLogs = async (req: Request, res: Response) => {
    try {
        const orderId = req.params.orderId;
        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Order ID is required',
            });
        }

        const result = await productionService.getOrderTimelineLogs(orderId);

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getOrderTimelineLogs error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve order timeline logs',
        });
    }
};

export const updateProductionLog = async (req: Request, res: Response) => {
    try {
        const id = req.params.id;
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'Production log ID is required',
            });
        }

        const validatedData = updateProductionLogSchema.parse(req.body);
        const userId = req.user!.id;
        const userRole = req.user!.role;

        const result = await productionService.updateProductionLog(
            id,
            validatedData as any,
            userId,
            userRole
        );

        return res.status(200).json({
            success: true,
            message: 'Production log updated successfully',
            data: result,
        });
    } catch (error: any) {
        console.error('updateProductionLog error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 500).json({
            success: false,
            message: error.message || 'Failed to update production log',
            errors: error.errors || undefined,
        });
    }
};

export const submitQCReview = async (req: Request, res: Response) => {
    try {
        const id = req.params.id;
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'Production log ID is required',
            });
        }

        const validatedData = submitQCReviewSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.submitQCReview(
            id,
            validatedData,
            userId
        );

        return res.status(200).json({
            success: true,
            message: 'QC review submitted successfully',
            data: result,
        });
    } catch (error: any) {
        console.error('submitQCReview error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 500).json({
            success: false,
            message: error.message || 'Failed to submit QC review',
            errors: error.errors || undefined,
        });
    }
};

export const deleteProductionLog = async (req: Request, res: Response) => {
    try {
        const id = req.params.id;
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'Production log ID is required',
            });
        }

        await productionService.deleteProductionLog(id);

        return res.status(200).json({
            success: true,
            message: 'Production log deleted successfully',
        });
    } catch (error: any) {
        console.error('deleteProductionLog error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to delete production log',
        });
    }
};

export const getProductionStats = async (req: Request, res: Response) => {
    try {
        const { startDate, endDate, branchId, filterType, month, year } = req.query;

        const result = await productionService.getProductionStats({
            startDate: startDate as string | undefined,
            endDate: endDate as string | undefined,
            branchId: branchId as string | undefined,
            filterType: filterType as string | undefined,
            month: month ? parseInt(month as string) : undefined,
            year: year ? parseInt(year as string) : undefined,
        });

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getProductionStats error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve production statistics',
        });
    }
};

export const getSanitizedActiveOrders = async (req: Request, res: Response) => {
    try {
        const { search, includeCompleted, status } = req.query;
        const result = await productionService.getSanitizedActiveOrders(
            search as string | undefined,
            includeCompleted === 'true',
            status as string | undefined
        );

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getSanitizedActiveOrders error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve active orders',
        });
    }
};

export const getOrderImageStatus = async (req: Request, res: Response) => {
    try {
        const { orderId } = req.params;
        const { status, search } = req.query;

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Order ID is required',
            });
        }

        const result = await productionService.getOrderImageStatus(
            orderId,
            status as string | undefined,
            search as string | undefined
        );

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getOrderImageStatus error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve image status',
        });
    }
};

export const startWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = startWorkSessionSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.startWorkSession(
            validatedData,
            userId
        );

        return res.status(201).json({
            success: true,
            message: `Work started successfully on ${result.lockedCount} image(s)`,
            data: result,
        });
    } catch (error: any) {
        console.error('startWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not give you these images. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const getActiveWorkSession = async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const sessions = await productionService.getOpenWorkSessions(userId);

        return res.status(200).json({
            success: true,
            data: sessions[0] ?? null,
            activeSessions: sessions.filter((session) => session.status === 'active'),
        });
    } catch (error: any) {
        console.error('getActiveWorkSession error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve active session',
        });
    }
};

export const finishWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = finishWorkSessionSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.finishWorkSession(
            validatedData,
            userId,
            [Role.ADMIN, Role.SUPER_ADMIN].includes(req.user!.role as Role)
        );

        return res.status(200).json({
            success: true,
            message: `Work session completed! ${result.imagesCompleted} image(s) updated.`,
            data: result,
        });
    } catch (error: any) {
        console.error('finishWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not save your submitted work. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const cancelWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = cancelWorkSessionSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.cancelWorkSession(
            validatedData.sessionId,
            userId,
            validatedData.reason,
            { imageNames: validatedData.imageNames }
        );

        return res.status(200).json({
            success: true,
            message: result.message,
            data: result,
        });
    } catch (error: any) {
        console.error('cancelWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not release these images. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const getHeldWorkSessions = async (req: Request, res: Response) => {
    try {
        const result = await productionService.getHeldWorkSessions(req.user!.id);
        return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
        console.error('getHeldWorkSessions error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve held sessions',
        });
    }
};

export const pauseWorkSession = async (req: Request, res: Response) => {
    try {
        const { sessionId } = sessionIdOnlySchema.parse(req.body);
        const result = await productionService.pauseWorkSession(sessionId, req.user!.id);
        return res.status(200).json({
            success: true,
            message: 'Work session put on hold. Your timer is frozen.',
            data: result,
        });
    } catch (error: any) {
        console.error('pauseWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not put this work on hold. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const resumeWorkSession = async (req: Request, res: Response) => {
    try {
        const { sessionId } = sessionIdOnlySchema.parse(req.body);
        const result = await productionService.resumeWorkSession(sessionId, req.user!.id);
        return res.status(200).json({
            success: true,
            message: 'Work session resumed. Timer is running again.',
            data: result,
        });
    } catch (error: any) {
        console.error('resumeWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not resume this work. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const getLiveWorkSessions = async (req: Request, res: Response) => {
    try {
        const result = await productionService.getLiveWorkSessions(
            req.user!.id,
            req.user!.role,
            typeof req.query.shiftId === 'string' ? req.query.shiftId : undefined
        );
        return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
        console.error('getLiveWorkSessions error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve live work sessions',
        });
    }
};

export const getProductionEditors = async (req: Request, res: Response) => {
    try {
        const result = await productionService.getProductionEditors(
            req.user!.id,
            req.user!.role
        );
        return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
        console.error('getProductionEditors error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve editors',
        });
    }
};

export const adminCancelWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = cancelWorkSessionSchema.parse(req.body);
        const result = await productionService.cancelWorkSession(
            validatedData.sessionId,
            req.user!.id,
            validatedData.reason,
            { isSupervisor: true, imageNames: validatedData.imageNames }
        );
        return res.status(200).json({
            success: true,
            message: result.message,
            data: result,
        });
    } catch (error: any) {
        console.error('adminCancelWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not release these images. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const adminFinishWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = adminFinishWorkSessionSchema.parse(req.body);
        const result = await productionService.adminFinishWorkSession(
            validatedData,
            req.user!.id
        );
        return res.status(200).json({
            success: true,
            message: `Session force-finished. ${result.imagesCompleted} image(s) updated.`,
            data: result,
        });
    } catch (error: any) {
        console.error('adminFinishWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not save your submitted work. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const reassignWorkSession = async (req: Request, res: Response) => {
    try {
        const validatedData = reassignWorkSessionSchema.parse(req.body);
        const result = await productionService.reassignWorkSession(
            validatedData,
            req.user!.id
        );
        return res.status(200).json({
            success: true,
            message: result.message,
            data: result,
        });
    } catch (error: any) {
        console.error('reassignWorkSession error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not hand this work over. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const flagImageRevision = async (req: Request, res: Response) => {
    try {
        const validatedData = flagImageRevisionSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.flagImageRevision(
            validatedData,
            userId
        );

        return res.status(200).json({
            success: true,
            message: result.message,
            data: result,
        });
    } catch (error: any) {
        console.error('flagImageRevision error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not send these images back for revision. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const qcApproveImages = async (req: Request, res: Response) => {
    try {
        const validatedData = qcApproveImagesSchema.parse(req.body);
        const userId = req.user!.id;

        const result = await productionService.qcApproveImages(
            validatedData,
            userId
        );

        return res.status(200).json({
            success: true,
            message: result.message,
            data: result,
        });
    } catch (error: any) {
        console.error('qcApproveImages error:', error);
        return res.status(error.name === 'ZodError' ? 400 : 400).json({
            success: false,
            message: error.message || 'We could not approve these images. Please refresh and try again.',
            errors: error.errors || undefined,
        });
    }
};

export const getStaffPerformanceAnalytics = async (
    req: Request,
    res: Response
) => {
    try {
        const {
            startDate,
            endDate,
            month,
            year,
            staffId,
            shiftId,
            branchId,
            filterType,
        } = req.query;

        const result = await productionService.getStaffPerformanceAnalytics({
            startDate: startDate as string | undefined,
            endDate: endDate as string | undefined,
            month: month ? parseInt(month as string) : undefined,
            year: year ? parseInt(year as string) : undefined,
            staffId: staffId as string | undefined,
            shiftId: shiftId as string | undefined,
            branchId: branchId as string | undefined,
            filterType: filterType as string | undefined,
        });

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getStaffPerformanceAnalytics error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve staff performance analytics',
        });
    }
};

export const getStaffEditedImages = async (req: Request, res: Response) => {
    try {
        const userId = req.user!.id;
        const userRole = req.user!.role;

        let targetStaffId = req.query.staffId as string | undefined;

        // If targetStaffId is not provided, or standard staff is querying, find their own staff ID
        if (!targetStaffId || (userRole === Role.STAFF && !targetStaffId)) {
            const staff = await StaffModel.findOne({ userId }).select('_id').lean();
            if (!staff) {
                return res.status(404).json({
                    success: false,
                    message: 'Your account is not linked to a staff profile. Ask HR to link your profile.',
                });
            }
            targetStaffId = staff._id.toString();
        }

        const filters = {
            search: req.query.search as string | undefined,
            status: req.query.status as string | undefined,
            step: req.query.step as string | undefined,
            filterType: req.query.filterType as string | undefined,
            startDate: req.query.startDate as string | undefined,
            endDate: req.query.endDate as string | undefined,
            month: req.query.month ? parseInt(req.query.month as string) : undefined,
            year: req.query.year ? parseInt(req.query.year as string) : undefined,
            page: req.query.page ? parseInt(req.query.page as string) : 1,
            limit: req.query.limit ? parseInt(req.query.limit as string) : 20,
        };

        const result = await productionService.getStaffEditedImages(targetStaffId, filters);

        return res.status(200).json({
            success: true,
            data: result,
        });
    } catch (error: any) {
        console.error('getStaffEditedImages error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to retrieve staff edited images',
        });
    }
};



export const getOrderActivity = async (req: Request, res: Response) => {
    try {
        const data = await productionService.getOrderActivity(req.params.orderId!, Number(req.query.page) || 1, req.query.imageName as string | undefined, Number(req.query.limit) || 30);
        return res.json({ success: true, data });
    } catch (error: any) { return res.status(400).json({ success: false, message: error.message }); }
};

const resolveReportScope = async (req: Request) => {
    const now = new Date();
    const month = Math.min(12, Math.max(1, parseInt(req.query.month as string) || now.getMonth() + 1));
    const year = parseInt(req.query.year as string) || now.getFullYear();
    let staffId = req.query.staffId as string | undefined;
    // Supervisors may report on anyone; editors only ever see their own data.
    const supervisorRoles: string[] = [Role.SUPER_ADMIN, Role.ADMIN, Role.HR_MANAGER, Role.TEAM_LEADER];
    if (!supervisorRoles.includes(req.user!.role)) {
        const own = await StaffModel.findOne({ userId: req.user!.id }).select('_id').lean();
        staffId = own ? String(own._id) : '000000000000000000000000';
    }
    return {
        month,
        year,
        staffId,
        branchId: req.query.branchId as string | undefined,
        userRole: req.user!.role as string,
    };
};

export const getMonthlyEditorReport = async (req: Request, res: Response) => {
    try {
        const scope = await resolveReportScope(req);
        const result = await productionService.getMonthlyEditorReport(scope);
        return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
        console.error('getMonthlyEditorReport error:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to build monthly report',
        });
    }
};
