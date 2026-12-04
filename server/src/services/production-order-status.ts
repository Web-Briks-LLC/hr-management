import Order, { AUTO_COMPLETE_NOTE } from '../models/order.model.js';
import Image from '../models/order-image.model.js';
import Session from '../models/production-session.model.js';
import type { ClientSession } from 'mongoose';
import type { OrderStatus } from '../types/order.type.js';

export class ProductionCloseConflict extends Error {}

export const orderIsClosedForProduction = (status?: string) =>
    status === 'ready_to_deliver' || status === 'completed' || status === 'delivered' || status === 'cancelled';

export const orderCompletedByPayment = (order: { status: string; timeline?: { note?: string | undefined }[] }) =>
    order.status === 'completed' && order.timeline?.at(-1)?.note === AUTO_COMPLETE_NOTE;

export const paymentCompletedOrderFilter = {
    status: 'completed',
    $expr: { $eq: [{ $arrayElemAt: ['$timeline.note', -1] }, AUTO_COMPLETE_NOTE] },
};

export async function checkProductionBeforeClosing(orderId: string, status: OrderStatus, session?: ClientSession) {
    const open = await Session.countDocuments({ orderId, status: { $in: ['active', 'paused'] } })
        .session(session ?? null);
    if (open) {
        throw new ProductionCloseConflict(
            `This order has ${open} open production ${open === 1 ? 'batch' : 'batches'}. Review them in Production → Team activity before closing the order.`,
        );
    }
    if (status === 'cancelled') return;
    const order = await Order.findById(orderId).select('imageRegistryLocked imageQuantity').session(session ?? null).lean();
    if (!order) return;
    const images = await Image.find({ orderId }).select('imageName status').session(session ?? null).lean();
    const approved = new Set(images.filter((image) => image.status === 'completed')
        .map((image) => image.imageName.replace(/\.[^.]+$/, '')));
    if (images.some((image) => image.status !== 'completed') ||
        (order.imageRegistryLocked && approved.size < order.imageQuantity)) {
        throw new ProductionCloseConflict('Finish editing and approve all registered images in Quality Check before closing this order.');
    }
}
