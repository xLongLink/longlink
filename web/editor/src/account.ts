import type { IWorkbenchConstructionOptions } from './vs/workbench/browser/web.api';

type Account = NonNullable<IWorkbenchConstructionOptions['platformAccount']>['user'];
type Organization = { id: string; name: string };

function memberships(data: unknown): Organization[] {
    if (!Array.isArray(data)) return [];
    const organizations: Organization[] = [];
    for (const item of data as unknown[]) {
        if (!item || typeof item !== 'object' || !('organization' in item)) continue;
        const org = item.organization;
        if (!org || typeof org !== 'object' || !('id' in org) || !('name' in org)) continue;
        if (typeof org.id === 'string' && org.id && typeof org.name === 'string') {
            organizations.push({ id: org.id, name: org.name });
        }
    }
    return organizations;
}

export class PlatformAccount extends EventTarget {
    user: Account;
    organizations: Organization[] = [];
    private pending?: AbortController;

    constructor(private readonly origin: string) {
        super();
    }

    async refresh() {
        this.pending?.abort();
        const request = new AbortController();
        this.pending = request;
        let user: Account;
        let organizations: Organization[] = [];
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
                    const membershipResponse = await fetch(`${this.origin}/api/v1/me/organizations`, {
                        credentials: 'include',
                        cache: 'no-store',
                        signal: request.signal
                    });
                    if (membershipResponse.ok) organizations = memberships(await membershipResponse.json());
                }
            }
        } catch {
            // The editor can run without a platform session.
        }
        if (request.signal.aborted) return;
        this.user = user;
        this.organizations = organizations;
        this.dispatchEvent(new Event('change'));
    }

    async signOut() {
        const response = await fetch(`${this.origin}/api/v1/auth/logout`, { method: 'POST', credentials: 'include' });
        if (response.status !== 204) throw new Error('Sign out failed. Please try again.');
        this.pending?.abort();
        this.user = undefined;
        this.organizations = [];
        this.dispatchEvent(new Event('change'));
    }
}
