import type { Workspace } from '@/protocol.js';

export const workbenchEntry = 'workbench/workbench.web.main.internal';

export type Project = {
    accountId: string;
    organization: string;
    device: string;
    name: string;
    origin: string;
    secret: string;
    workspace: Workspace;
    renew?: () => Promise<string>;
};

export function workspaceId(project: Project, userId: string | undefined) {
    const { accountId, organization, device, name, origin, workspace } = project ?? {};
    if (
        accountId !== userId ||
        typeof organization !== 'string' ||
        (organization !== '' && !organization.trim()) ||
        [accountId, device, name, origin, workspace?.name].some((value) => typeof value !== 'string' || !value.trim())
    ) {
        throw new Error(
            'Workspace identity is missing or does not match your account. Reload the page and reopen the project.'
        );
    }
    const identity = JSON.stringify([accountId, organization, device, name, origin, workspace.name]);
    return new TextEncoder().encode(identity).toBase64({ alphabet: 'base64url', omitPadding: true });
}

function lockClient(id: string, accept?: () => boolean) {
    const acquired = Promise.withResolvers<'busy' | 'declined' | 'held'>();
    void navigator.locks
        .request(`recovery:${id}`, { ifAvailable: true }, async (lock) => {
            if (!lock || (accept && !accept())) {
                acquired.resolve(lock ? 'declined' : 'busy');
                return;
            }
            acquired.resolve('held');
            await new Promise<void>((resolve) => {
                function release(event: PageTransitionEvent) {
                    if (event.persisted) return;
                    window.removeEventListener('pagehide', release);
                    resolve();
                }
                window.addEventListener('pagehide', release);
            });
        })
        .catch(acquired.reject);
    return acquired.promise;
}

export async function recoveryClient(
    id: string,
    { origin, workspace, accountId, device, organization, name }: Project
) {
    const key = `vswork.recovery:${id}`;
    const legacyKey = `vswork.recovery:${origin}/${workspace.name}/${accountId}`;
    const tabLegacy = sessionStorage.getItem(legacyKey);
    const legacy = tabLegacy ?? localStorage.getItem(legacyKey);
    const claim = `vswork.recovery.claim:${legacy}`;
    const unclaimed = legacy && !accountId.includes('/') && !localStorage.getItem(claim);
    const saved = sessionStorage.getItem(key) ?? (tabLegacy && unclaimed ? null : localStorage.getItem(key));
    if (saved && (await lockClient(saved)) === 'held') {
        sessionStorage.setItem(key, saved);
        return saved;
    }

    let persist = !saved;
    if (!saved && unclaimed) {
        const result = await lockClient(legacy, () => {
            if (localStorage.getItem(claim) || (!tabLegacy && localStorage.getItem(key))) return false;
            const confirmed = window.confirm(
                `Recover earlier unsaved edits for ${workspace.name} at ${origin} (account ${accountId})?\n\n` +
                    `The earlier session did not record its device or organization. Continue only if it belongs to:\n` +
                    `Project: ${name}\nDevice: ${device}\nOrganization: ${organization || 'Personal workspace'}`
            );
            if (!confirmed) return false;
            localStorage.setItem(claim, id);
            if (!localStorage.getItem(key)) localStorage.setItem(key, legacy);
            return true;
        });
        if (result === 'held') {
            sessionStorage.setItem(key, legacy);
            return legacy;
        }
        persist = result !== 'busy';
    }

    const client = crypto.randomUUID();
    if ((await lockClient(client)) !== 'held') throw new Error('Could not lock a new recovery session.');
    if (persist && !localStorage.getItem(key)) localStorage.setItem(key, client);
    sessionStorage.setItem(key, client);
    return client;
}

export interface Session {
    project: Project;
    account: EventTarget & {
        signIn(): void;
        user?: {
            id: string;
            name: string;
            email: string;
            avatar: string;
            fallbackAvatar: string;
            theme: 'system' | 'light' | 'dark';
        };
        showMenu(settings: () => void): void;
        applyTheme?(scheme: 'light' | 'dark', color: (id: string) => string | undefined): void;
        preferences?: EventTarget & {
            readonly values: Record<string, unknown>;
            readonly keys: readonly string[];
            change(key: string, value: unknown): void;
        };
        renderProfile(container: HTMLElement): void | (() => void);
        signOut(): Promise<void>;
    };
    projects: () => void;
    close: () => void;
    connected: (value: boolean) => void;
}

export type SampleSession = Pick<Session, 'account'>;
export type SettingsSession = Pick<Session, 'account' | 'close'>;

export interface WorkspaceWindow extends Window {
    startWorkspace?: (session: Session | SampleSession | SettingsSession) => Promise<{ hasDirty(): boolean }>;
}
