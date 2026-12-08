import { createContext } from 'react';

export type ConfirmationOptions = {
    title: string;
    description?: string;
    cancelLabel?: string;
    actionLabel: string;
    actionVariant?: 'default' | 'destructive';
    onAction: () => void | Promise<void>;
};

export const ConfirmationContext = createContext<((options: ConfirmationOptions) => void) | null>(null);
