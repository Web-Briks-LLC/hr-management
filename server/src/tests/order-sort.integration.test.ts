import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose, { Types } from 'mongoose';
import Order from '../models/order.model.js';
import orderService from '../services/order.service.js';

const uri = process.env.ORDER_TEST_MONGO || 'mongodb://127.0.0.1:27017/?directConnection=true';

test('inserting a same-date order preserves the relative order across list pages', async () => {
    await mongoose.connect(uri, { dbName: `order_sort_test_${Date.now()}`, autoIndex: false });
    try {
        const orderDate = new Date('2026-01-01');
        const existing = Array.from({ length: 16 }, (_, index) => ({
            _id: new Types.ObjectId(),
            orderName: `Order ${index + 1}`,
            orderDate,
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        }));
        await Order.collection.insertMany(existing);

        const listIds = async () => {
            const first = await orderService.getAllOrdersFromDB({ page: 1, limit: 10 });
            const second = await orderService.getAllOrdersFromDB({ page: 2, limit: 10 });
            return [...first.orders, ...second.orders].map((order) => String(order._id));
        };
        const before = await listIds();
        const newest = new Types.ObjectId();
        await Order.collection.insertOne({
            _id: newest,
            orderName: 'Newest order',
            orderDate,
            createdAt: new Date('2026-01-01T00:01:00Z'),
        });
        const after = await listIds();

        assert.deepEqual(after.filter((id) => id !== String(newest)), before);
        assert.deepEqual(after, [String(newest), ...existing.toReversed().map((order) => String(order._id))]);
    } finally {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});
