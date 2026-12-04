import OrderModel from '../models/order.model.js';
import ClientModel from '../models/client.model.js';
import ServiceModel from '../models/service.model.js';
import OrderImageModel from '../models/order-image.model.js';
import type {
    IOrder,
    OrderStatus,
    OrderPriority,
    IOrderRequiredStep,
} from '../types/order.type.js';
import mongoose from 'mongoose';
import earningService from './earning.service.js';
import { ensureProductionGuards, lockProductionGuards } from './production-transaction.js';
import { checkProductionBeforeClosing, orderIsClosedForProduction } from './production-order-status.js';
import { escapeRegex } from '../lib/sanitize.js';

interface CreateOrderData {
    orderName: string;
    clientId: string;
    orderDate: Date;
    deadline: Date;
    imageQuantity: number;
    imageNames?: string[];
    perImagePrice: number;
    totalPrice: number;
    services: string[];
    requiredSteps?: Array<{
        stepId?: string;
        name: string;
        code: string;
        serviceId?: any;
        order?: number;
    }>;
    returnFileFormat: string;
    instruction?: string;
    priority?: OrderPriority;
    notes?: string;
    contactPersonId?: string;
    createdBy: string;
}

interface UpdateOrderData {
    orderName?: string;
    clientId?: string;
    orderDate?: Date;
    deadline?: Date;
    imageQuantity?: number;
    perImagePrice?: number;
    totalPrice?: number;
    services?: string[];
    requiredSteps?: Array<{
        stepId?: string;
        name: string;
        code: string;
        serviceId?: any;
        order?: number;
    }>;
    returnFileFormat?: string;
    instruction?: string;
    status?: OrderStatus;
    priority?: OrderPriority;
    notes?: string;
    contactPersonId?: string | null;
    completedAt?: Date;
    deliveredAt?: Date;
}

interface GetOrdersFilters {
    clientId?: string;
    clientIds?: string[]; // Ownership filter: restrict to specific client IDs
    status?: OrderStatus;
    priority?: OrderPriority;
    startDate?: string;
    endDate?: string;
    month?: number;
    year?: number;
    search?: string;
    page?: number;
    limit?: number;
    createdBy?: string;
}

async function createOrderInDB(data: CreateOrderData): Promise<IOrder> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const names = data.imageNames || [];
        if ((names.length > 0 && names.length !== data.imageQuantity) || names.some((name) => !name || name.trim() !== name) || new Set(names).size !== names.length) {
            throw new Error('Image filenames must be unique and match the order quantity');
        }
        const servicesDocs = await ServiceModel.find({ _id: { $in: data.services } }).session(session).lean();
        if (!data.services.length || servicesDocs.length !== new Set(data.services).size || servicesDocs.some((svc) => !svc.steps?.length)) {
            throw new Error('Each selected service must have micro-services');
        }
        const requested = data.requiredSteps || [];
        const resolvedSteps: IOrderRequiredStep[] = [];
        for (const svc of servicesDocs) {
            const selected = requested.filter((step) => String(step.serviceId) === String(svc._id));
            if (!selected.length) throw new Error(`Select a micro-service for ${svc.name}`);
            for (const step of selected) {
                const catalogStep = svc.steps?.find((item) => String(item._id) === step.stepId || item.code === step.code);
                if (!catalogStep) throw new Error(`Invalid micro-service for ${svc.name}`);
                resolvedSteps.push({
                    stepId: String(catalogStep._id || catalogStep.code), name: catalogStep.name,
                    code: catalogStep.code, serviceId: svc._id, order: catalogStep.order || 0,
                });
            }
        }
        if (resolvedSteps.length !== requested.length) throw new Error('Micro-services must belong to selected services');

        // Create order with initial timeline entry
        const orderData = {
            ...data,
            requiredSteps: resolvedSteps,
            imageRegistryLocked: names.length > 0,
            revisionCount: 0,
            revisionInstructions: [],
            timeline: [
                {
                    status: 'pending' as OrderStatus,
                    timestamp: new Date(),
                    changedBy: data.createdBy,
                    note: 'Order created',
                },
            ],
        };


        const orders = await (OrderModel as any).create([orderData], { session });
        const order = orders[0];

        if (names.length) {
            await OrderImageModel.insertMany(names.map((imageName) => ({
                orderId: order._id,
                imageName,
                requiredSteps: resolvedSteps.map((step) => step.name),
            })), { session });
        }

        // Auto-create or update monthly earning for this order
        const client = await ClientModel.findById(data.clientId).session(session).lean();
        const currency = (client as { currency?: string } | null)?.currency || 'USD';

        await earningService.createEarningForOrder({
            orderId: (order._id as mongoose.Types.ObjectId).toString(),
            clientId: data.clientId,
            orderDate: data.orderDate,
            orderAmount: data.totalPrice,
            imageQty: data.imageQuantity,
            currency,
            createdBy: data.createdBy,
        }, session);

        await session.commitTransaction();
        return order;
    } catch (error) {
        await session.abortTransaction();
        console.error('Error in createOrderInDB transaction:', error);
        throw error;
    } finally {
        session.endSession();
    }
}

async function getAllOrdersFromDB(filters: GetOrdersFilters): Promise<{
    orders: IOrder[];
    total: number;
    page: number;
    totalPages: number;
}> {
    const {
        clientId,
        status,
        priority,
        startDate,
        endDate,
        month,
        year,
        search,
        page = 1,
        limit = 20,
        createdBy,
    } = filters;

    const pipeline: any[] = [];

    // Match stage construction
    const andConditions: Record<string, unknown>[] = [];
    const matchStage: Record<string, unknown> = {};

    if (clientId) {
        matchStage.clientId = new mongoose.Types.ObjectId(clientId);
    }

    // Ownership filter: restrict to specific client IDs or createdBy (used by Telemarketer role)
    if (filters.clientIds || createdBy) {
        const ownershipClauses: Record<string, unknown>[] = [];
        if (createdBy) {
            ownershipClauses.push({ createdBy: new mongoose.Types.ObjectId(createdBy) });
        }
        if (filters.clientIds && filters.clientIds.length > 0) {
            ownershipClauses.push({
                clientId: {
                    $in: filters.clientIds.map((id) => new mongoose.Types.ObjectId(id)),
                },
            });
        }
        if (ownershipClauses.length === 1 && ownershipClauses[0]) {
            andConditions.push(ownershipClauses[0]);
        } else if (ownershipClauses.length > 1) {
            andConditions.push({ $or: ownershipClauses });
        }
    }

    if (status) {
        matchStage.status = status;
    }

    if (priority) {
        matchStage.priority = priority;
    }

    if (startDate || endDate) {
        const orderDateFilter: Record<string, unknown> = {};
        if (startDate) {
            orderDateFilter.$gte = new Date(startDate);
        }
        if (endDate) {
            orderDateFilter.$lte = new Date(endDate);
        }
        matchStage.orderDate = orderDateFilter;
    }

    // Month and Year filtering
    if (month || year) {
        const filterYear = year || new Date().getFullYear();

        if (month) {
            // Filter by specific month and year
            const startOfMonth = new Date(filterYear, month - 1, 1);
            const endOfMonth = new Date(filterYear, month, 0, 23, 59, 59, 999);
            matchStage.orderDate = {
                ...((matchStage.orderDate as Record<string, unknown>) || {}),
                $gte: startOfMonth,
                $lte: endOfMonth,
            };
        } else {
            // Filter by year only
            const startOfYear = new Date(filterYear, 0, 1);
            const endOfYear = new Date(filterYear, 11, 31, 23, 59, 59, 999);
            matchStage.orderDate = {
                ...((matchStage.orderDate as Record<string, unknown>) || {}),
                $gte: startOfYear,
                $lte: endOfYear,
            };
        }
    }

    if (search) {
        const matchingClients = await ClientModel.find({
            $or: [
                { name: { $regex: escapeRegex(search), $options: 'i' } },
                { clientId: { $regex: escapeRegex(search), $options: 'i' } },
            ],
        }).select('_id');

        const matchingClientIds = matchingClients.map((client) => client._id);

        andConditions.push({
            $or: [
                { orderName: { $regex: escapeRegex(search), $options: 'i' } },
                { clientId: { $in: matchingClientIds } },
            ],
        });
    }

    if (Object.keys(matchStage).length > 0) {
        andConditions.push(matchStage);
    }

    const finalMatch =
        andConditions.length === 0
            ? {}
            : andConditions.length === 1
            ? andConditions[0]
            : { $and: andConditions };

    pipeline.push({ $match: finalMatch });

    // Lookups (Population replacement)

    // Client
    pipeline.push({
        $lookup: {
            from: 'clients',
            localField: 'clientId',
            foreignField: '_id',
            as: 'clientId',
        },
    });
    pipeline.push({
        $unwind: { path: '$clientId', preserveNullAndEmptyArrays: true },
    });

    // Services
    pipeline.push({
        $lookup: {
            from: 'services',
            localField: 'services',
            foreignField: '_id',
            as: 'services',
        },
    });

    // ReturnFileFormat
    pipeline.push({
        $lookup: {
            from: 'returnfileformats', // Verify collection name usually lowecase plural
            localField: 'returnFileFormat',
            foreignField: '_id',
            as: 'returnFileFormat',
        },
    });
    pipeline.push({
        $unwind: {
            path: '$returnFileFormat',
            preserveNullAndEmptyArrays: true,
        },
    });

    // Earning (Virtual) imitation
    pipeline.push({
        $lookup: {
            from: 'earnings',
            localField: '_id',
            foreignField: 'orderId',
            as: 'earning',
        },
    });
    pipeline.push({
        $unwind: { path: '$earning', preserveNullAndEmptyArrays: true },
    });

    // Sort
    pipeline.push({ $sort: { orderDate: -1, createdAt: -1, _id: -1 } });

    // Pagination
    const skip = (page - 1) * limit;

    // Facet for total count and paginated results
    const facetPipeline = [
        {
            $facet: {
                totalPrototype: [{ $count: 'total' }],
                orders: [
                    { $skip: skip },
                    { $limit: limit },
                    {
                        $project: {
                            orderName: 1,
                            clientId: {
                                _id: 1,
                                clientId: 1,
                                name: 1,
                                email: 1,
                                emails: 1,
                                currency: 1,
                                officeAddress: 1,
                                address: 1,
                                teamMembers: 1,
                            },
                            contactPersonId: 1,
                            orderDate: 1,
                            deadline: 1,
                            imageQuantity: 1,
                            imageRegistryLocked: 1,
                            perImagePrice: 1,
                            totalPrice: 1,
                            services: {
                                _id: 1,
                                name: 1,
                            },
                            requiredSteps: 1,
                            returnFileFormat: {
                                _id: 1,
                                name: 1,
                                extension: 1,
                            },
                            instruction: 1,
                            status: 1,
                            priority: 1,
                            notes: 1,
                            revisionCount: 1,
                            isLegacy: 1,
                            revisionInstructions: 1,
                            timeline: 1,
                            completedAt: 1,
                            deliveredAt: 1,
                            invoiceNumber: 1,
                            isPaid: 1,
                            createdBy: 1,
                            earning: {
                                _id: 1,
                                status: 1,
                            },
                            createdAt: 1,
                            updatedAt: 1,
                        },
                    },
                ],
            },
        },
        {
            $project: {
                total: { $arrayElemAt: ['$totalPrototype.total', 0] },
                orders: 1,
            },
        },
    ];

    pipeline.push(...facetPipeline);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [result] = await OrderModel.aggregate(pipeline);

    const total = result?.total || 0;
    const orders = result?.orders || [];

    // Transform/Project specific fields if needed to match previous populate
    // But since we did simple lookups, fields are fully populated objects now
    // We might want to project only specific fields for 'clientId' etc to match lean() + populate select
    // However, for resolving the 500 error, full objects are acceptable if not too heavy.
    // The previous populate selected specific fields:
    // clientId: 'clientId name email currency officeAddress address'
    // services: 'name'
    // returnFileFormat: 'name extension'
    // Map/Transform if needed
    // earning: 'status'

    // We can add a projection stage inside the facet, or map the results.
    // For simplicity and to avoid huge response, let's map in memory or refine pipeline if needed.
    // For now, let's just return what we have to ensure it works.

    return {
        orders: orders as IOrder[],
        total,
        page,
        totalPages: Math.ceil(total / limit),
    };
}

async function getOrderByIdFromDB(id: string): Promise<IOrder | null> {
    const order = await OrderModel.findById(id)
        .populate(
            'clientId',
            'clientId name email emails phone currency officeAddress address createdBy assignedTelemarketer teamMembers',
        )
        .populate('services', 'name description')
        .populate('returnFileFormat', 'name extension')
        .populate('earning', 'status')
        .lean();

    if (order && order.createdBy) {
        // Manually fetch createdBy user since it's a native collection
        const { default: UserModel } = await import('../models/user.model.js');
        const user = await UserModel.findOne(
            { _id: new mongoose.Types.ObjectId(order.createdBy.toString()) },
            { projection: { name: 1, email: 1 } },
        );
        if (user) {
            // @ts-ignore
            order.createdBy = user;
        }
    }
    return order;
}

async function updateOrderInDB(
    id: string,
    data: UpdateOrderData,
): Promise<IOrder | null> {
    const keys = data.status && orderIsClosedForProduction(data.status) ? [`order:${id}`] : [];
    if (keys.length) await ensureProductionGuards(keys);
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        if (keys.length && data.status) {
            await lockProductionGuards(keys, session);
            await checkProductionBeforeClosing(id, data.status, session);
        }
        // Handle status changes
        if (data.status === 'completed' && !data.completedAt) {
            data.completedAt = new Date();
        }
        if (data.status === 'delivered' && !data.deliveredAt) {
            data.deliveredAt = new Date();
        }

        // Fetch old order data BEFORE updating
        const oldOrder = (await OrderModel.findById(id).session(session).lean()) as IOrder | null;
        if (oldOrder?.imageRegistryLocked) {
            const sameIds = (left: unknown[], right: unknown[]) =>
                left.map(String).sort().join('|') === right.map(String).sort().join('|');
            const existingSteps = (oldOrder.requiredSteps || []).map((step) => `${step.serviceId}:${step.code}:${step.name}`).sort();
            const nextSteps = (data.requiredSteps || []).map((step) => `${step.serviceId}:${step.code}:${step.name}`).sort();
            if ((data.imageQuantity !== undefined && data.imageQuantity !== oldOrder.imageQuantity) ||
                (data.clientId !== undefined && String(data.clientId) !== String(oldOrder.clientId)) ||
                (data.services !== undefined && !sameIds(data.services, oldOrder.services)) ||
                (data.requiredSteps !== undefined && !sameIds(nextSteps, existingSteps))) {
                throw new Error('Registered images, client and work process are fixed for this order. Create a new order for a different set of images or steps.');
            }
        }

        const order = await OrderModel.findByIdAndUpdate(id, data, {
            new: true,
            runValidators: true,
            session,
        })
            .populate(
                'clientId',
                'clientId name email emails currency officeAddress address createdBy assignedTelemarketer teamMembers',
            )
            .populate('services', 'name')
            .populate('returnFileFormat', 'name extension')
            .lean();

        // Update monthly earning if order amount, imageQty, date or clientId changes
        if (order && oldOrder) {
            const isClientChanged = data.clientId && oldOrder.clientId && data.clientId.toString() !== oldOrder.clientId.toString();

            if (isClientChanged) {
                // Delete from old client's earning
                await earningService.deleteEarningForOrder(
                    id,
                    oldOrder.totalPrice,
                    oldOrder.imageQuantity,
                    session,
                );

                // Add to new client's earning
                const currency = (order.clientId as any)?.currency || 'USD';
                await earningService.createEarningForOrder({
                    orderId: id,
                    clientId: data.clientId as string,
                    orderDate: data.orderDate || order.orderDate,
                    orderAmount: data.totalPrice !== undefined ? data.totalPrice : order.totalPrice,
                    imageQty: data.imageQuantity !== undefined ? data.imageQuantity : order.imageQuantity,
                    currency,
                    createdBy: order.createdBy ? order.createdBy.toString() : '',
                }, session);

                // Unlink from old InvoiceRecord if it was part of one
                if (oldOrder.invoiceNumber) {
                    const { InvoiceRecord } = await import('../models/invoice-record.model.js');
                    await InvoiceRecord.updateOne(
                        { invoiceNumber: oldOrder.invoiceNumber },
                        { $pull: { orderIds: id, items: { _id: id } } },
                        { session }
                    );

                    // Unset invoiceNumber on the order
                    await OrderModel.updateOne(
                        { _id: id },
                        { $unset: { invoiceNumber: "" } },
                        { session }
                    );
                }
            } else {
                const updateData: any = {
                    orderAmount: data.totalPrice !== undefined ? data.totalPrice : order.totalPrice,
                    oldOrderAmount: oldOrder.totalPrice,
                    imageQty: data.imageQuantity !== undefined ? data.imageQuantity : order.imageQuantity,
                    oldImageQty: oldOrder.imageQuantity,
                    orderDate: data.orderDate !== undefined ? data.orderDate : order.orderDate,
                    oldOrderDate: oldOrder.orderDate,
                };

                await earningService.updateEarningForOrder(id, updateData, session);
            }
        }

        await session.commitTransaction();
        return order as IOrder;
    } catch (error) {
        await session.abortTransaction();
        console.error('Error in updateOrderInDB transaction:', error);
        throw error;
    } finally {
        session.endSession();
    }
}

async function deleteOrderFromDB(id: string): Promise<IOrder | null> {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        // Get order data before deletion to update earning
        const order = await OrderModel.findById(id).session(session).lean();

        // Remove from monthly earning
        if (order) {
            await earningService.deleteEarningForOrder(
                id,
                order.totalPrice,
                order.imageQuantity,
                session,
            );
        }

        const deletedOrder = await OrderModel.findByIdAndDelete(id).session(session).lean();

        await session.commitTransaction();
        return deletedOrder as IOrder;
    } catch (error) {
        await session.abortTransaction();
        console.error('Error in deleteOrderFromDB transaction:', error);
        throw error;
    } finally {
        session.endSession();
    }
}

// Update status with timeline tracking
async function updateOrderStatusWithTimeline(
    id: string,
    status: OrderStatus,
    changedBy: string,
    note?: string,
): Promise<IOrder | null> {
    const updateData: Record<string, unknown> = {
        status,
        $push: {
            timeline: {
                status,
                timestamp: new Date(),
                changedBy,
                note: note || `Status changed to ${status}`,
            },
        },
    };

    if (status === 'completed') {
        updateData.completedAt = new Date();
    }
    if (status === 'delivered') {
        updateData.deliveredAt = new Date();
    }
    if (status === 'revision') {
        updateData.$inc = { revisionCount: 1 };
    }

    const update = () => OrderModel.findByIdAndUpdate(id, updateData, {
        new: true,
        runValidators: true,
    })
        .populate(
            'clientId',
            'clientId name email emails currency officeAddress address',
        )
        .populate('services', 'name')
        .populate('returnFileFormat', 'name extension')
        .lean();
    if (!orderIsClosedForProduction(status)) return update();
    const keys = [`order:${id}`];
    await ensureProductionGuards(keys);
    return mongoose.connection.transaction(async (session) => {
        await lockProductionGuards(keys, session);
        await checkProductionBeforeClosing(id, status, session);
        return update();
    });
}

// Extend deadline
async function extendDeadline(
    id: string,
    newDeadline: Date,
    reason: string,
    changedBy: string,
): Promise<IOrder | null> {
    // Get current order to preserve original deadline
    const order = await OrderModel.findById(id);
    if (!order) return null;

    const updateData: Record<string, unknown> = {
        deadline: newDeadline,
        $push: {
            timeline: {
                status: order.status,
                timestamp: new Date(),
                changedBy,
                note: `Deadline extended: ${reason}`,
            },
        },
    };

    // Store original deadline if not already stored
    if (!order.originalDeadline) {
        updateData.originalDeadline = order.deadline;
    }

    return OrderModel.findByIdAndUpdate(id, updateData, {
        new: true,
        runValidators: true,
    })
        .populate(
            'clientId',
            'clientId name email emails currency officeAddress address',
        )
        .populate('services', 'name')
        .populate('returnFileFormat', 'name extension')
        .lean();
}

// Add revision instruction
async function addRevision(
    id: string,
    instruction: string,
    createdBy: string,
): Promise<IOrder | null> {
    const updateData = {
        status: 'revision' as OrderStatus,
        $inc: { revisionCount: 1 },
        $push: {
            revisionInstructions: {
                instruction,
                createdAt: new Date(),
                createdBy,
            },
            timeline: {
                status: 'revision' as OrderStatus,
                timestamp: new Date(),
                changedBy: createdBy,
                note: 'Revision requested',
            },
        },
    };

    return OrderModel.findByIdAndUpdate(id, updateData, {
        new: true,
        runValidators: true,
    })
        .populate(
            'clientId',
            'clientId name email emails currency officeAddress address teamMembers',
        )
        .populate('services', 'name')
        .populate('returnFileFormat', 'name extension')
        .lean();
}

async function getOrderStatsFromDB(clientIds?: string[]): Promise<{
    total: number;
    pending: number;
    inProgress: number;
    qualityCheck: number;
    revision: number;
    readyToDeliver: number;
    completed: number;
    delivered: number;
    overdue: number;
}> {
    const now = new Date();
    const filter: Record<string, unknown> = {};
    if (clientIds) {
        filter.clientId = { $in: clientIds.map((id) => new mongoose.Types.ObjectId(id)) };
    }

    const [
        total,
        pending,
        inProgress,
        qualityCheck,
        revision,
        readyToDeliver,
        completed,
        delivered,
        overdue,
    ] = await Promise.all([
        OrderModel.countDocuments(filter),
        OrderModel.countDocuments({ ...filter, status: 'pending' }),
        OrderModel.countDocuments({ ...filter, status: 'in_progress' }),
        OrderModel.countDocuments({ ...filter, status: 'quality_check' }),
        OrderModel.countDocuments({ ...filter, status: 'revision' }),
        OrderModel.countDocuments({ ...filter, status: 'ready_to_deliver' }),
        OrderModel.countDocuments({ ...filter, status: 'completed' }),
        OrderModel.countDocuments({ ...filter, status: 'delivered' }),
        OrderModel.countDocuments({
            ...filter,
            deadline: { $lt: now },
            status: { $nin: ['completed', 'delivered', 'cancelled'] },
        }),
    ]);

    return {
        total,
        pending,
        inProgress,
        qualityCheck,
        revision,
        readyToDeliver,
        completed,
        delivered,
        overdue,
    };
}

async function getOrdersByClientFromDB(
    clientId: string,
    limit: number = 10,
): Promise<IOrder[]> {
    return OrderModel.find({ clientId })
        .populate('services', 'name')
        .populate('returnFileFormat', 'name extension')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean() as Promise<IOrder[]>;
}

// Get distinct years from orders
async function getOrderYearsFromDB(): Promise<number[]> {
    const result = await OrderModel.aggregate([
        {
            $group: {
                _id: { $year: '$orderDate' },
            },
        },
        {
            $sort: { _id: -1 }, // Sort descending (newest first)
        },
    ]);
    return result.map((r) => r._id);
}

export default {
    createOrderInDB,
    getAllOrdersFromDB,
    getOrderByIdFromDB,
    updateOrderInDB,
    deleteOrderFromDB,
    updateOrderStatusWithTimeline,
    extendDeadline,
    addRevision,
    getOrderStatsFromDB,
    getOrdersByClientFromDB,
    getOrderYearsFromDB,
};
