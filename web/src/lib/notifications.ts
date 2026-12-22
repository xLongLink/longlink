import { createContext, useContext } from 'react';
import { toast } from 'sonner';
import type { ExternalToast } from 'sonner';

export const NotificationContext = createContext<((message: string) => void) | null>(null);

/** Returns the mounted API provider's normal-message notification channel. */
export function useNotification() {
    const showMessage = useContext(NotificationContext);

    if (!showMessage) throw new Error('Notifications require ApiProvider');

    return showMessage;
}

/** Limits the global Sonner store to notifications owned by one mounted API provider. */
export function createNotifications(toasterId: string) {
    let active = true;
    let generation = 0;
    const notifications = new Set<string | number>();

    const dismiss = () => {
        for (const id of notifications) toast.dismiss(id);
        notifications.clear();
    };

    function forget({ id }: { id: string | number }) {
        notifications.delete(id);
    }

    const publish = (kind: 'error' | 'message', message: string) => {
        if (!active) return;

        const options: ExternalToast = { toasterId, onDismiss: forget, onAutoClose: forget };

        const id = kind === 'error' ? toast.error(message, options) : toast(message, options);
        notifications.add(id);
    };

    return {
        notify: (message: string) => publish('error', message),
        showMessage: (message: string) => publish('message', message),
        dismiss,
        activate: () => {
            active = true;
            generation += 1;
        },
        dispose: () => {
            active = false;
            generation += 1;
            const disposedGeneration = generation;

            // StrictMode reconnects the same owner before microtasks; a real unmount does not.
            queueMicrotask(() => {
                if (generation === disposedGeneration) dismiss();
            });
        }
    };
}
