import { z } from 'zod';

export const emailPayloadSchema = z.object({
    email: z.string().trim().min(1, 'Email is required').pipe(z.email('Enter a valid email address'))
});

export const passwordSchema = z
    .string()
    .min(1, 'Password is required')
    .max(1024, 'Password cannot exceed 1024 characters');

export function emailSearch(value: string) {
    const email = value.trim();
    return email ? `?${new URLSearchParams({ email })}` : '';
}
