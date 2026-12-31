import type { IWorkbenchConstructionOptions } from './vs/workbench/browser/web.api';

type Account = NonNullable<IWorkbenchConstructionOptions['platformAccount']>['user'];

export class PlatformAccount extends EventTarget {
    user: Account;
    private pending?: AbortController;

    constructor(private readonly origin: string) {
        super();
    }

    async refresh() {
        this.pending?.abort();
        const request = new AbortController();
        this.pending = request;
        let user: Account;
        try {
            const response = await fetch(`${this.origin}/api/v1/me`, {
                credentials: 'include',
                cache: 'no-store',
                signal: request.signal
            });
            if (response.ok) {
                const data: unknown = await response.json();
                if (
                    data &&
                    typeof data === 'object' &&
                    'name' in data &&
                    typeof data.name === 'string' &&
                    'email' in data &&
                    typeof data.email === 'string' &&
                    'avatar' in data &&
                    typeof data.avatar === 'string'
                ) {
                    const avatar = URL.parse(data.avatar);
                    user = {
                        name: data.name,
                        email: data.email,
                        avatar: avatar && ['http:', 'https:'].includes(avatar.protocol) ? avatar.href : ''
                    };
                }
            }
        } catch {
            // The editor can run without a platform session.
        }
        if (request.signal.aborted) return;
        this.user = user;
        this.dispatchEvent(new Event('change'));
    }

    async signOut() {
        const response = await fetch(`${this.origin}/api/v1/auth/logout`, { method: 'POST', credentials: 'include' });
        if (response.status !== 204) throw new Error('Sign out failed. Please try again.');
        this.pending?.abort();
        this.user = undefined;
        this.dispatchEvent(new Event('change'));
    }
}
