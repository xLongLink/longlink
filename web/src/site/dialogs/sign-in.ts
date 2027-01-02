import type { ComponentProps } from 'svelte';

import SignIn from '@/site/dialogs/SignIn.svelte';
import { view } from '@/site/view';

let active: HTMLDialogElement | undefined;

export function signIn(refresh: ComponentProps<typeof SignIn>['refresh'], lock?: { owner: string; discard(): void }) {
    if (active?.open) return;
    const dialog = document.createElement('dialog');
    active = dialog;
    dialog.className =
        'group m-auto h-[min(900px,80dvh)] max-h-full w-[min(1400px,80vw)] max-w-full overflow-hidden rounded-lg border bg-background text-inherit shadow-xl open:flex open:flex-col data-maximized:h-[calc(100dvh-16px)] data-maximized:w-[calc(100vw-16px)]';
    dialog.setAttribute('aria-label', 'Sign in');
    if (lock) {
        dialog.oncancel = (event) => {
            event.preventDefault();
            if (!confirm('Close all editors? Unsaved edits may be lost.')) return;
            dialog.close();
            lock.discard();
        };
    }
    const dispose = view(SignIn, { dialog, refresh, owner: lock?.owner })(dialog);
    dialog.onclose = () => {
        if (active === dialog) active = undefined;
        dispose();
        dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
}
