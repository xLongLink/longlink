import { mount, unmount } from 'svelte';

import Settings from '@/site/dialogs/Settings.svelte';
import type { Session } from '@/workbench/browser/session';

export function openSettings(account: Session['account'], editorSettings?: () => void) {
    const { user, preferences } = account;
    if (!user || !preferences) return;
    const dialog = document.createElement('dialog');
    dialog.className =
        'settings m-auto max-h-[85dvh] w-[min(94vw,520px)] rounded-lg border bg-background p-6 text-inherit shadow-xl';
    dialog.setAttribute('aria-label', 'Settings');
    const instance = mount(Settings, {
        target: dialog,
        props: { dialog, preferences, editorSettings, renderProfile: account.renderProfile.bind(account) }
    });
    const changed = () => {
        if (account.user?.id !== user.id) dialog.close();
    };
    account.addEventListener('change', changed);
    dialog.onclose = () => {
        account.removeEventListener('change', changed);
        void unmount(instance);
        dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
}
