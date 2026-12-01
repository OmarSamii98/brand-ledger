import { z } from 'zod';
import { toCents } from '../shared/finance';

const trimmed = (max: number) => z.string().trim().max(max, `Must be at most ${max} characters`);
const optionalText = (max: number) =>
  z
    .preprocess((v) => (typeof v === 'string' ? v.trim() || null : v === undefined ? null : v), z.string().max(max, `Must be at most ${max} characters`).nullable())
    .optional()
    .transform((v) => v ?? null);

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, 'Not a valid calendar date');

export const amountCents = z.union([z.string(), z.number()]).transform((v, ctx) => {
  try {
    const cents = toCents(v);
    if (cents <= 0) {
      ctx.addIssue({ code: 'custom', message: 'Amount must be greater than zero' });
      return z.NEVER;
    }
    if (cents > 100_000_000_000) {
      ctx.addIssue({ code: 'custom', message: 'Amount is unrealistically large' });
      return z.NEVER;
    }
    return cents;
  } catch (e) {
    ctx.addIssue({ code: 'custom', message: (e as Error).message });
    return z.NEVER;
  }
});

const password = z.string().min(8, 'Password must be at least 8 characters').max(200);
const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(200);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Pick a valid colour');

export const partnerSetupSchema = z.object({
  name: trimmed(80).min(2, 'Name is required'),
  email,
  password,
});

export const setupSchema = z.object({
  brandName: trimmed(80).min(2, 'Brand name is required'),
  setupToken: z.string().optional(),
  partners: z
    .tuple([partnerSetupSchema, partnerSetupSchema])
    .refine(([a, b]) => a.email !== b.email, { message: 'Each partner needs a different email', path: [1, 'email'] }),
});

export const loginSchema = z.object({ email, password: z.string().min(1, 'Password is required').max(200) });

export const expenseSchema = z.object({
  title: trimmed(120).min(2, 'Title is required'),
  description: optionalText(2000),
  amount: amountCents,
  paymentDate: isoDate,
  categoryId: z.coerce.number().int().positive('Choose a category'),
  paidBy: z.coerce.number().int().positive('Choose who paid'),
  notes: optionalText(2000),
});

export const expenseUpdateSchema = expenseSchema.extend({ version: z.coerce.number().int().positive() });

export const settlementSchema = z
  .object({
    fromUserId: z.coerce.number().int().positive(),
    toUserId: z.coerce.number().int().positive(),
    amount: amountCents,
    date: isoDate,
    method: optionalText(60),
    notes: optionalText(1000),
  })
  .refine((s) => s.fromUserId !== s.toUserId, { message: 'Choose two different partners', path: ['toUserId'] });

export const categorySchema = z.object({
  name: trimmed(60).min(2, 'Name is required'),
  color,
  group: z.enum(['production', 'marketing', 'operations', 'other']),
});

export const categoryUpdateSchema = categorySchema.extend({ archived: z.boolean().optional() });

export const profileSchema = z.object({
  name: trimmed(80).min(2, 'Name is required'),
  email,
  phone: optionalText(40),
  title: optionalText(80),
  color,
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: password,
});

export const brandSchema = z.object({ brandName: trimmed(80).min(2, 'Brand name is required') });

const optionalDate = z.preprocess((v) => (v === '' || v === null ? undefined : v), isoDate.optional());

export const expenseQuerySchema = z.object({
  partner: z.coerce.number().int().positive().optional().catch(undefined),
  category: z.coerce.number().int().positive().optional().catch(undefined),
  from: optionalDate,
  to: optionalDate,
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['date', 'amount', 'created']).optional().catch(undefined),
  order: z.enum(['asc', 'desc']).optional().catch(undefined),
  page: z.coerce.number().int().positive().optional().catch(undefined),
  pageSize: z.coerce.number().int().positive().max(500).optional().catch(undefined),
});

export const rangeQuerySchema = z.object({ from: optionalDate, to: optionalDate });
