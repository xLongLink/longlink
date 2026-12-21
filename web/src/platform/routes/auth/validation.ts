import { z } from 'zod';

export const emailSchema = z.string().trim().min(1, 'Email is required').pipe(z.email('Enter a valid email address'));

export const emailPayloadSchema = z.object({ email: emailSchema });

export const passwordSchema = z
    .string()
    .min(1, 'Password is required')
    .max(1024, 'Password cannot exceed 1024 characters');

export type EmailPayload = z.infer<typeof emailPayloadSchema>;
