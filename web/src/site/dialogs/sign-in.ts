import { html, render } from 'lit';

import { read } from '@/lib/api';
import { zCurrentUser } from '@/lib/generated/platform-api-v1/zod.gen';
import { titleBar } from '@/site/dialogs/dialog';

type User = ReturnType<typeof zCurrentUser.parse>;

export async function signIn(refresh: (user?: User) => Promise<void>) {
    const dialog = document.createElement('dialog');
    dialog.className =
        'group m-auto h-[min(900px,80dvh)] max-h-full w-[min(1400px,80vw)] max-w-full overflow-hidden rounded-lg border bg-background text-inherit shadow-xl open:flex open:flex-col data-maximized:h-[calc(100dvh-16px)] data-maximized:w-[calc(100vw-16px)]';
    dialog.setAttribute('aria-label', 'Sign in');
    const controller = new AbortController();
    const { signal } = controller;
    dialog.onclose = () => {
        controller.abort();
        dialog.remove();
    };
    render(
        html`${titleBar(
                'Account',
                'account',
                () => dialog.close(),
                html`<button
                    class="ml-auto grid size-8 cursor-pointer place-items-center rounded hover:bg-current/10"
                    aria-label="Maximize"
                    @click=${(event: MouseEvent) => {
                        const maximized = dialog.toggleAttribute('data-maximized');
                        (event.currentTarget as HTMLButtonElement).ariaLabel = maximized ? 'Restore' : 'Maximize';
                    }}
                >
                    <span class="codicon codicon-screen-full group-data-maximized:hidden!"></span>
                    <span class="codicon codicon-screen-normal group-[:not([data-maximized])]:hidden!"></span>
                </button>`
            )}
            <div class="flex flex-1 overflow-auto p-6">
                <div
                    class="settings m-auto w-full max-w-[360px] [&_h1]:text-[26px] [&_input]:bg-[light-dark(#eee,#3c3c3c)]"
                ></div>
            </div>`,
        dialog
    );
    const body = dialog.querySelector<HTMLElement>('.settings')!;
    document.body.append(dialog);
    dialog.showModal();
    const complete = async (user?: User) => {
        if (!dialog.open) return;
        dialog.close();
        await refresh(user);
    };
    try {
        const { auth } = await import('@/site/routes/auth');
        const content = await auth('/login', signal, false, complete);
        if (signal.aborted) return;
        render(content, body);
        body.querySelector('input')?.focus();
        let latestAttempt = 0;
        window.addEventListener(
            'focus',
            async () => {
                const attempt = ++latestAttempt;
                try {
                    const user = await read('/api/v1/me', zCurrentUser, signal);
                    if (attempt === latestAttempt) await complete(user);
                } catch {}
            },
            { signal }
        );
    } catch {
        render(html`<p role="alert">Could not open sign in.</p>`, body);
    }
}
