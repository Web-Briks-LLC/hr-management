import type { Request, Response } from 'express';
import { ProductionCloseConflict } from '../services/production-order-status.js';
import orderService from '../services/order.service.js';
import emailService from '../services/email.service.js';
import { isTelemarketer } from '../utils/telemarketer.util.js';
import type { OrderStatus, OrderPriority } from '../types/order.type.js';
import { Role } from '../constants/role.js';
import mongoose from 'mongoose';
import ClientModel from '../models/client.model.js';
import { maskClientData } from '../utils/clientMask.util.js';
import {
    canSeeFinalOrderStatus,
    maskFinalOrderStatus,
} from '../utils/orderStatusMask.util.js';

function isTelemarketerOrderOwner(order: any, userId: string): boolean {
    if (!order) return false;
    const clientObj = order.clientId as any;
    const clientOwnerId =
        clientObj?.createdBy?._id?.toString() ||
        clientObj?.createdBy?.toString();
    const assignedTMId =
        clientObj?.assignedTelemarketer?._id?.toString() ||
        clientObj?.assignedTelemarketer?.toString();
    const orderCreatorId =
        order.createdBy?._id?.toString() || order.createdBy?.toString();

    return (
        clientOwnerId === userId ||
        assignedTMId === userId ||
        orderCreatorId === userId
    );
}

async function createOrder(req: Request, res: Response) {
    try {
        const {
            orderName,
            clientId,
            orderDate,
            deadline,
            imageQuantity,
            imageNames = [],
            perImagePrice,
            totalPrice,
            services,
            returnFileFormat,
            instruction,
            priority,
            notes,
            contactPersonId,
        } = req.body;
        const userId = req.user?.id;

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        if (!Array.isArray(imageNames) || (imageNames.length > 0 && imageNames.length !== imageQuantity) ||
            imageNames.some((name) => typeof name !== 'string' || !name || name.trim() !== name || name.includes('/') || name.includes('\\')) ||
            new Set(imageNames).size !== imageNames.length) {
            return res.status(400).json({ message: 'Upload a unique, exact filename for every image in the order' });
        }

        let finalPerImagePrice = perImagePrice;
        let finalTotalPrice = totalPrice;

        // Ownership enforcement for telemarketers: can only create orders for their own clients
        if (
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                const client = await ClientModel.findById(clientId).lean();
                const isOwner =
                    client &&
                    (client.createdBy?.toString() === userId ||
                        client.assignedTelemarketer?.toString() === userId);
                if (!client || !isOwner) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You can only create orders for your own or assigned clients',
                    });
                }
            } else if (req.user.role === Role.TEAM_LEADER) {
                // Team leaders can never set prices for any client
                finalPerImagePrice = 0;
                finalTotalPrice = 0;
            }
        }

        // Build order data, filtering out empty strings for optional ObjectId fields
        const orderData: Record<string, unknown> = {
            orderName,
            clientId,
            orderDate: new Date(orderDate),
            deadline: new Date(deadline),
            imageQuantity,
            imageNames,
            perImagePrice: finalPerImagePrice,
            totalPrice: finalTotalPrice,
            services,
            returnFileFormat,
            createdBy: userId,
        };

        // Only include optional fields if they have valid values
        if (instruction) orderData.instruction = instruction;
        if (priority) orderData.priority = priority;
        if (notes) orderData.notes = notes;
        if (contactPersonId) orderData.contactPersonId = contactPersonId;
        if (req.body.requiredSteps) orderData.requiredSteps = req.body.requiredSteps;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const order = await orderService.createOrderInDB(orderData as any);


        return res.status(201).json({
            message: 'Order created successfully',
            data: order,
        });
    } catch (error) {
        console.error('Error creating order:', error);
        const errorMessage =
            error instanceof Error ? error.message : 'Unknown error';
        return res
            .status(500)
            .json({ message: 'Internal server error', error: errorMessage });
    }
}

async function getAllOrders(req: Request, res: Response) {
    try {
        const {
            clientId,
            status,
            priority,
            startDate,
            endDate,
            month,
            year,
            search,
            page,
            limit,
        } = req.query;
        const userId = req.user?.id;

        // Build filters object conditionally to avoid undefined values
        const filters: {
            clientId?: string;
            clientIds?: string[];
            status?: OrderStatus;
            priority?: OrderPriority;
            startDate?: string;
            endDate?: string;
            month?: number;
            year?: number;
            search?: string;
            page: number;
            limit: number;
            createdBy?: string;
        } = {
            page: page ? parseInt(page as string) : 1,
            limit: limit ? parseInt(limit as string) : 20,
        };

        if (clientId) filters.clientId = clientId as string;
        if (status) filters.status = status as OrderStatus;
        if (priority) filters.priority = priority as OrderPriority;
        if (startDate) filters.startDate = startDate as string;
        if (endDate) filters.endDate = endDate as string;
        if (month) filters.month = parseInt(month as string);
        if (year) filters.year = parseInt(year as string);
        if (search) filters.search = (search as string).trim();

        // Ownership filtering: Telemarketers only see orders of their own added clients
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                const myClients = await ClientModel.find({
                    $or: [{ createdBy: userId }, { assignedTelemarketer: userId }],
                })
                    .select('_id')
                    .lean();
                const myClientIds = myClients.map((c) => c._id.toString());
                filters.clientIds = myClientIds;
                filters.createdBy = userId;
            }
        }

        const result = await orderService.getAllOrdersFromDB(filters);

        // Data masking for non-TM Team Leaders
        if (userId && req.user && req.user.role === Role.TEAM_LEADER) {
            const isTM = await isTelemarketer(userId);
            if (!isTM) {
                result.orders.forEach((order) => {
                    const clientObj = order.clientId as any;
                    if (clientObj) {
                        order.clientId = maskClientData(clientObj) as any;
                    }
                    order.perImagePrice = 0;
                    order.totalPrice = 0;
                });
            }
        }

        // Hide final `completed` / `delivered` statuses from non-admin roles
        if (!canSeeFinalOrderStatus(req.user?.role)) {
            result.orders.forEach((order) =>
                maskFinalOrderStatus(order as { status?: string }, req.user?.role)
            );
        }

        return res.status(200).json({
            message: 'Orders retrieved successfully',
            data: result.orders,
            meta: {
                total: result.total,
                page: result.page,
                totalPages: result.totalPages,
            },
        });
    } catch (error) {
        console.error('Error getting orders:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getOrderById(req: Request, res: Response) {
    try {
        const id = req.params.id;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        const order = await orderService.getOrderByIdFromDB(id);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Ownership enforcement for telemarketers
        const userId = req.user?.id;
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                if (!isTelemarketerOrderOwner(order, userId)) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You do not have permission to view this order',
                    });
                }
            }
        }

        // Data masking for non-TM Team Leaders
        if (userId && req.user && req.user.role === Role.TEAM_LEADER) {
            const isTM = await isTelemarketer(userId);
            if (!isTM && order.clientId && typeof order.clientId === 'object') {
                const clientObj = order.clientId as any;
                order.clientId = maskClientData(clientObj) as any;
                order.perImagePrice = 0;
                order.totalPrice = 0;
            }
        }

        // Hide final `completed` / `delivered` statuses from non-admin roles
        if (!canSeeFinalOrderStatus(req.user?.role)) {
            maskFinalOrderStatus(order as { status?: string }, req.user?.role);
        }

        return res.status(200).json({
            message: 'Order retrieved successfully',
            data: order,
        });
    } catch (error) {
        console.error('Error getting order:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function updateOrder(req: Request, res: Response) {
    try {
        const id = req.params.id;
        const {
            orderName,
            clientId,
            orderDate,
            deadline,
            imageQuantity,
            perImagePrice,
            totalPrice,
            services,
            requiredSteps,
            returnFileFormat,
            instruction,
            status,
            priority,
            notes,
            contactPersonId,
        } = req.body;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        const existingOrder = await orderService.getOrderByIdFromDB(id);
        if (!existingOrder) {
            return res.status(404).json({ message: 'Order not found' });
        }

        let finalPerImagePrice = perImagePrice;
        let finalTotalPrice = totalPrice;

        // Ownership enforcement for telemarketers
        const userId = req.user?.id;
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                if (!isTelemarketerOrderOwner(existingOrder, userId)) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You do not have permission to update this order',
                    });
                }
            } else if (req.user.role === Role.TEAM_LEADER) {
                // Team leaders can never set prices for any client
                finalPerImagePrice = 0;
                finalTotalPrice = 0;
            }
        }

        // Build update object conditionally to avoid undefined values
        const updateData: Record<string, unknown> = {};
        if (orderName !== undefined) updateData.orderName = orderName;
        if (clientId !== undefined) updateData.clientId = clientId;
        if (orderDate !== undefined) updateData.orderDate = new Date(orderDate);
        if (deadline !== undefined) updateData.deadline = new Date(deadline);
        if (imageQuantity !== undefined)
            updateData.imageQuantity = imageQuantity;
        if (finalPerImagePrice !== undefined)
            updateData.perImagePrice = finalPerImagePrice;
        if (finalTotalPrice !== undefined) updateData.totalPrice = finalTotalPrice;
        if (services !== undefined) updateData.services = services;
        if (requiredSteps !== undefined) updateData.requiredSteps = requiredSteps;
        if (returnFileFormat !== undefined)
            updateData.returnFileFormat = returnFileFormat;
        if (instruction !== undefined) updateData.instruction = instruction;
        if (status !== undefined) updateData.status = status;
        if (priority !== undefined) updateData.priority = priority;
        if (notes !== undefined) updateData.notes = notes;
        if (contactPersonId !== undefined) {
            updateData.contactPersonId = contactPersonId === '' ? null : contactPersonId;
        }

        const order = await orderService.updateOrderInDB(id, updateData);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        return res.status(200).json({
            message: 'Order updated successfully',
            data: order,
        });
    } catch (error) {
        if (error instanceof ProductionCloseConflict) return res.status(409).json({ message: error.message });
        console.error('Error updating order:', error);
        if (error instanceof Error && error.message.startsWith('Registered images,')) {
            return res.status(409).json({ message: error.message });
        }
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function deleteOrder(req: Request, res: Response) {
    try {
        const id = req.params.id;
        const userId = req.user?.id;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        // Check if user is admin
        const { default: UserModel } = await import('../models/user.model.js');
        const user = await UserModel.findOne({
            _id: new mongoose.Types.ObjectId(userId),
        });

        if (!user || !['admin', 'super_admin'].includes(user.role)) {
            return res.status(403).json({
                message: 'Forbidden. Only admins can delete orders.',
            });
        }

        const order = await orderService.deleteOrderFromDB(id);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        return res.status(200).json({
            message: 'Order deleted successfully',
        });
    } catch (error) {
        console.error('Error deleting order:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

// Update status with timeline tracking
async function updateOrderStatus(req: Request, res: Response) {
    try {
        const id = req.params.id;
        const { status, note, sendEmail, customEmailMessage } = req.body;
        const userId = req.user?.id;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        const existingOrder = await orderService.getOrderByIdFromDB(id);
        if (!existingOrder) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Ownership enforcement for telemarketers
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                if (!isTelemarketerOrderOwner(existingOrder, userId)) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You do not have permission to update this order status',
                    });
                }
            }
        }

        if (!status) {
            return res.status(400).json({ message: 'Status is required' });
        }

        // Only admin / super_admin may set the final `completed` / `delivered` statuses
        if (
            (status === 'completed' || status === 'delivered') &&
            !canSeeFinalOrderStatus(req.user?.role)
        ) {
            return res.status(403).json({
                message:
                    'Forbidden: Only admin can mark an order as completed or delivered',
            });
        }

        const order = await orderService.updateOrderStatusWithTimeline(
            id,
            status,
            userId,
            note,
        );

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Send email notification if requested.
        // HR managers are not allowed to send status updates to the client.
        if (
            sendEmail &&
            customEmailMessage &&
            req.user?.role !== Role.HR_MANAGER
        ) {
            try {
                const client = order.clientId as any;
                if (client?.emails?.length > 0) {
                    // Support multi-recipient: selectedEmails (array) takes priority
                    let recipients: string[] = [];

                    if (
                        Array.isArray(req.body.selectedEmails) &&
                        req.body.selectedEmails.length > 0
                    ) {
                        recipients = req.body.selectedEmails;
                    } else if (
                        typeof req.body.selectedEmail === 'string' &&
                        req.body.selectedEmail.trim() !== ''
                    ) {
                        recipients = [req.body.selectedEmail];
                    } else {
                        recipients = [client.emails[0]];
                    }

                    // Send to all selected recipients
                    for (const recipientEmail of recipients) {
                        await emailService.sendOrderStatusEmail({
                            to: recipientEmail,
                            clientName: client.name || '',
                            orderName: (order as any).orderName || '',
                            status,
                            message: customEmailMessage,
                        });
                    }
                }
            } catch (emailError) {
                console.error('Failed to send status email:', emailError);
                // Don't fail the request — order is already updated
            }
        }

        return res.status(200).json({
            message: 'Order status updated successfully',
            data: order,
        });
    } catch (error) {
        if (error instanceof ProductionCloseConflict) return res.status(409).json({ message: error.message });
        console.error('Error updating order status:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

// Extend deadline
async function extendDeadline(req: Request, res: Response) {
    try {
        const id = req.params.id;
        const { newDeadline, reason } = req.body;
        const userId = req.user?.id;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        const existingOrder = await orderService.getOrderByIdFromDB(id);
        if (!existingOrder) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Ownership enforcement for telemarketers
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                if (!isTelemarketerOrderOwner(existingOrder, userId)) {
                    return res.status(403).json({
                        message:
                            "Forbidden: You do not have permission to extend this order's deadline",
                    });
                }
            }
        }

        if (!newDeadline) {
            return res
                .status(400)
                .json({ message: 'New deadline is required' });
        }

        const order = await orderService.extendDeadline(
            id,
            new Date(newDeadline),
            reason || 'Deadline extended',
            userId,
        );

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        return res.status(200).json({
            message: 'Deadline extended successfully',
            data: order,
        });
    } catch (error) {
        console.error('Error extending deadline:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

// Add revision
async function addRevision(req: Request, res: Response) {
    try {
        const id = req.params.id;
        const { instruction } = req.body;
        const userId = req.user?.id;

        if (!id) {
            return res.status(400).json({ message: 'Order ID is required' });
        }

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        const existingOrder = await orderService.getOrderByIdFromDB(id);
        if (!existingOrder) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Ownership enforcement for telemarketers
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                if (!isTelemarketerOrderOwner(existingOrder, userId)) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You do not have permission to add revision to this order',
                    });
                }
            }
        }

        if (!instruction) {
            return res
                .status(400)
                .json({ message: 'Revision instruction is required' });
        }

        const order = await orderService.addRevision(id, instruction, userId);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        return res.status(200).json({
            message: 'Revision added successfully',
            data: order,
        });
    } catch (error) {
        console.error('Error adding revision:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getOrderStats(req: Request, res: Response) {
    try {
        const userId = req.user?.id;
        let clientIds: string[] | undefined = undefined;

        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                const myClients = await ClientModel.find({
                    $or: [{ createdBy: userId }, { assignedTelemarketer: userId }],
                })
                    .select('_id')
                    .lean();
                clientIds = myClients.map((c) => c._id.toString());
            }
        }

        const stats = await orderService.getOrderStatsFromDB(clientIds);

        // Non-admin roles must not see `completed` / `delivered` counts:
        // fold them into the `readyToDeliver` bucket.
        if (!canSeeFinalOrderStatus(req.user?.role)) {
            stats.readyToDeliver += stats.completed + stats.delivered;
            stats.completed = 0;
            stats.delivered = 0;
        }

        return res.status(200).json({
            message: 'Order stats retrieved successfully',
            data: stats,
        });
    } catch (error) {
        console.error('Error getting order stats:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getOrdersByClient(req: Request, res: Response) {
    try {
        const clientId = req.params.clientId;
        const { limit } = req.query;

        if (!clientId) {
            return res.status(400).json({ message: 'Client ID is required' });
        }

        // Ownership enforcement for telemarketers: check if telemarketer owns the client
        const userId = req.user?.id;
        if (
            userId &&
            req.user &&
            [Role.STAFF, Role.TEAM_LEADER].includes(req.user.role as Role)
        ) {
            const isTM = await isTelemarketer(userId);
            if (isTM) {
                const { default: clientService } =
                    await import('../services/client.service.js');
                const client =
                    await clientService.getClientByIdFromDB(clientId);
                const clientOwnerId =
                    client?.createdBy?._id?.toString() ||
                    client?.createdBy?.toString();
                const assignedTMId =
                    client?.assignedTelemarketer?._id?.toString() ||
                    client?.assignedTelemarketer?.toString();
                if (!client || (clientOwnerId !== userId && assignedTMId !== userId)) {
                    return res.status(403).json({
                        message:
                            'Forbidden: You do not have permission to view orders for this client',
                    });
                }
            }
        }

        const orders = await orderService.getOrdersByClientFromDB(
            clientId,
            limit ? parseInt(limit as string) : 10,
        );

        // Hide final `completed` / `delivered` statuses from non-admin roles
        if (!canSeeFinalOrderStatus(req.user?.role)) {
            (orders as Array<{ status?: string }>).forEach((order) =>
                maskFinalOrderStatus(order, req.user?.role)
            );
        }

        return res.status(200).json({
            message: 'Client orders retrieved successfully',
            data: orders,
        });
    } catch (error) {
        console.error('Error getting client orders:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getOrderYears(_req: Request, res: Response) {
    try {
        const years = await orderService.getOrderYearsFromDB();

        return res.status(200).json({
            message: 'Order years retrieved successfully',
            data: years,
        });
    } catch (error) {
        console.error('Error getting order years:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
}

export {
    createOrder,
    getAllOrders,
    getOrderById,
    updateOrder,
    deleteOrder,
    updateOrderStatus,
    extendDeadline,
    addRevision,
    getOrderStats,
    getOrdersByClient,
    getOrderYears,
};
