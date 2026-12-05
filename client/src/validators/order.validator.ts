import { z } from 'zod';

export const createServiceSchema = z.object({
    name: z
        .string()
        .min(2, 'সার্ভিসের নাম অন্তত ২ অক্ষরের হতে হবে।')
        .max(100, 'সার্ভিসের নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারে।'),
    description: z
        .string()
        .max(500, 'বিবরণ সর্বোচ্চ ৫০০ অক্ষরের হতে পারে।')
        .optional(),
});

export const createReturnFileFormatSchema = z.object({
    name: z
        .string()
        .min(1, 'ফাইল ফরম্যাটের নাম লিখুন।')
        .max(20, 'ফরম্যাটের নাম সর্বোচ্চ ২০ অক্ষরের হতে পারে।'),
    extension: z
        .string()
        .min(1, 'ফাইলের এক্সটেনশন লিখুন।')
        .max(10, 'এক্সটেনশন সর্বোচ্চ ১০ অক্ষরের হতে পারে।')
        .regex(
            /^[a-zA-Z0-9]+$/,
            'এক্সটেনশনে শুধু ইংরেজি অক্ষর ও সংখ্যা ব্যবহার করুন।'
        ),
    description: z
        .string()
        .max(200, 'বিবরণ সর্বোচ্চ ২০০ অক্ষরের হতে পারে।')
        .optional(),
});

export const createOrderSchema = z.object({
    orderName: z
        .string()
        .min(2, 'অর্ডারের নাম অন্তত ২ অক্ষরের হতে হবে।')
        .max(200, 'অর্ডারের নাম সর্বোচ্চ ২০০ অক্ষরের হতে পারে।'),
    clientId: z.string().min(1, 'একজন ক্লায়েন্ট বেছে নিন।'),
    orderDate: z.string().min(1, 'অর্ডারের তারিখ বেছে নিন।'),
    deadline: z.string().min(1, 'কাজ শেষ করার সময়সীমা বেছে নিন।'),
    imageQuantity: z
        .number()
        .min(1, 'ছবির সংখ্যা অন্তত ১ হতে হবে।')
        .or(z.string().transform((val) => parseInt(val, 10)))
        .refine((val) => !isNaN(val as number) && (val as number) >= 1, {
            message: 'ছবির সংখ্যা অন্তত ১ হতে হবে।',
        }),
    imageNames: z
        .array(z.string().min(1))
        .optional()
        .refine((names) => !names || new Set(names).size === names.length, 'একই ফাইলের নাম একাধিকবার দেওয়া যাবে না।'),
    perImagePrice: z
        .number()
        .min(0, 'প্রতি ছবির মূল্য শূন্য বা তার বেশি হতে হবে।')
        .or(z.string().transform((val) => parseFloat(val)))
        .refine((val) => !isNaN(val as number) && (val as number) >= 0, {
            message: 'প্রতি ছবির মূল্য শূন্য বা তার বেশি হতে হবে।',
        }),
    totalPrice: z
        .number()
        .min(0, 'মোট মূল্য শূন্য বা তার বেশি হতে হবে।')
        .or(z.string().transform((val) => parseFloat(val)))
        .refine((val) => !isNaN(val as number) && (val as number) >= 0, {
            message: 'মোট মূল্য শূন্য বা তার বেশি হতে হবে।',
        }),
    services: z.array(z.string()).min(1, 'অন্তত একটি সার্ভিস বেছে নিন।'),
    returnFileFormat: z.string().min(1, 'ফেরত দেওয়ার ফাইল ফরম্যাট বেছে নিন।'),
    instruction: z
        .string()
        .max(2000, 'নির্দেশনা সর্বোচ্চ ২,০০০ অক্ষরের হতে পারে।')
        .optional(),
    priority: z
        .enum(['low', 'normal', 'high', 'urgent'])
        .optional()
        .default('normal'),
    contactPersonId: z.string().optional(),
    notes: z
        .string()
        .max(1000, 'নোট সর্বোচ্চ ১,০০০ অক্ষরের হতে পারে।')
        .optional(),
});

export const updateOrderSchema = createOrderSchema.partial().extend({
    status: z
        .enum([
            'pending',
            'in_progress',
            'quality_check',
            'revision',
            'completed',
            'delivered',
            'cancelled',
        ])
        .optional(),
});

export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type CreateReturnFileFormatInput = z.infer<
    typeof createReturnFileFormatSchema
>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
