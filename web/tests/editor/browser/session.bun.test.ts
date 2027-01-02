import { expect, test, vi } from 'bun:test';

import { Window } from 'happy-dom';

import { type Project, recoveryClient, workspaceId } from '@/workbench/browser/session.js';

const project: Project = {
    accountId: 'alice',
    organization: 'team',
    device: 'device/one',
    name: 'demo',
    origin: 'https://ide.example',
    secret: 'ticket',
    workspace: { name: '実験', status: 'running' }
};

test('workspace storage distinguishes owners, advertised projects and IDE names across ticket renewals', () => {
    // Arrange
    const identify = (value: Project) => workspaceId(value, value.accountId);

    // Act
    const id = identify(project);

    // Assert
    expect(identify({ ...project, secret: 'renewed' })).toBe(id);
    expect(identify({ ...project, accountId: 'bob' })).not.toBe(id);
    expect(identify({ ...project, organization: '' })).not.toBe(id);
    expect(identify({ ...project, device: 'two' })).not.toBe(id);
    expect(identify({ ...project, name: 'other' })).not.toBe(id);
    expect(identify({ ...project, device: 'device', name: 'one/demo' })).not.toBe(id);
    expect(identify({ ...project, origin: 'https://other.example' })).not.toBe(id);
    expect(identify({ ...project, workspace: { ...project.workspace, name: 'other' } })).not.toBe(id);
});

test('old shells and stale accounts must reload before opening a workspace', () => {
    // Arrange
    const old = { origin: project.origin, secret: project.secret, workspace: project.workspace };

    // Act & Assert
    expect(() => workspaceId(old as Project, 'alice')).toThrow(/Reload/);
    expect(() => workspaceId({ ...project, device: ' ' }, 'alice')).toThrow(/Reload/);
    expect(() => workspaceId(project, undefined)).toThrow(/Reload/);
    expect(() => workspaceId(project, 'bob')).toThrow(/Reload/);
});

const legacy = 'vswork.recovery:https://ide.example/実験/alice';
const previous = '00000000-0000-4000-8000-000000000001';
function recover(value = project) {
    return recoveryClient(workspaceId(value, value.accountId), value);
}

function browser() {
    const window = new Window({ url: 'https://app.example' });
    async function hide(persisted: boolean) {
        window.dispatchEvent(Object.assign(new window.Event('pagehide'), { persisted }));
        await new Promise<void>((resolve) => setImmediate(resolve));
    }
    const held = new Set<string>();
    const locks = {
        async request(name: string, _: unknown, use: (lock: object | null) => Promise<void>) {
            if (held.has(name)) return use(null);
            held.add(name);
            await use({});
            held.delete(name);
        }
    };
    const confirm = vi.fn((_message: string) => true);
    Object.assign(window, { confirm });
    vi.stubGlobal('navigator', { locks });
    vi.stubGlobal('window', window);
    vi.stubGlobal('sessionStorage', window.sessionStorage);
    vi.stubGlobal('localStorage', window.localStorage);
    return {
        hide,
        confirm,
        held,
        async [Symbol.asyncDispose]() {
            await hide(false);
            vi.unstubAllGlobals();
            window.close();
        }
    };
}

test('a confirmed legacy client stays with one project across page caching and reloads', async () => {
    // Arrange
    await using page = browser();
    localStorage.setItem(legacy, previous);

    // Act
    const client = await recover();
    await page.hide(true);
    const duplicate = await recover();
    await page.hide(false);
    sessionStorage.clear();
    const other = await recover({ ...project, device: 'second' });
    const team = await recover({ ...project, organization: 'other' });
    const reopened = await recover();

    // Assert
    expect(client).toBe(previous);
    expect(duplicate).not.toBe(client);
    expect(other).not.toBe(client);
    expect(team).not.toBe(client);
    expect(reopened).toBe(client);
    expect(localStorage.getItem(legacy)).toBe(previous);
    expect(page.confirm).toHaveBeenCalledTimes(1);
    expect(page.confirm).toHaveBeenCalledWith(expect.stringContaining(project.device));
});

test('each upgraded tab can claim its own draft without replacing the shared default', async () => {
    // Arrange
    await using page = browser();
    localStorage.setItem(legacy, previous);
    const first = await recover();
    sessionStorage.clear();
    const second = crypto.randomUUID();
    sessionStorage.setItem(legacy, second);

    // Act
    const restored = await recover();
    await page.hide(false);
    sessionStorage.clear();

    // Assert
    expect(restored).toBe(second);
    expect(await recover()).toBe(first);
});

test('declining leaves the legacy session available for the correct device', async () => {
    // Arrange
    await using page = browser();
    sessionStorage.setItem(legacy, previous);
    page.confirm.mockReturnValueOnce(false);

    // Act
    const fresh = await recover();
    await page.hide(false);
    const reopened = await recover();
    const correct = await recover({ ...project, device: 'second' });

    // Assert
    expect(fresh).not.toBe(previous);
    expect(reopened).toBe(fresh);
    expect(correct).toBe(previous);
    expect(sessionStorage.getItem(legacy)).toBe(previous);
    expect(page.confirm).toHaveBeenCalledTimes(2);
});

test('only an unlocked exact account, endpoint and IDE workspace match is offered', async () => {
    // Arrange
    await using page = browser();
    localStorage.setItem(legacy, previous);
    localStorage.setItem('vswork.recovery:https://ide.example/実験/', previous);
    page.held.add(`recovery:${previous}`);

    // Act
    const busy = await recover();
    page.held.clear();
    const account = await recover({ ...project, accountId: 'bob' });
    const endpoint = await recover({ ...project, origin: 'https://other.example' });
    const workspace = await recover({ ...project, workspace: { ...project.workspace, name: 'other' } });

    // Assert
    expect([busy, account, endpoint, workspace]).not.toContain(previous);
    expect(page.confirm).not.toHaveBeenCalled();
    sessionStorage.clear();
    expect(await recover()).toBe(previous);
});
