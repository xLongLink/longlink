import { PlatformAccount } from './account';
import type { WorkspaceFrame } from './client';
import { discover, endpoint } from './connection';
import type { Project, Session } from './workbench';

const address = document.querySelector<HTMLInputElement>('#address')!;
const token = document.querySelector<HTMLInputElement>('#token')!;
const form = document.querySelector('form')!;
const projects = document.querySelector<HTMLElement>('#projects')!;
const status = document.querySelector<HTMLElement>('#status')!;
const alert = document.querySelector<HTMLElement>('#error')!;
let busy = false;

async function run(action: () => void | Promise<void>) {
    if (busy) {
        return;
    }
    busy = true;
    alert.hidden = true;
    try {
        await action();
    } catch (error) {
        alert.textContent = error instanceof Error ? error.message : 'Request failed.';
        alert.hidden = false;
    } finally {
        status.textContent = '';
        busy = false;
    }
}

const choices = document.querySelector<HTMLElement>('#choices')!;
const connected = document.querySelector<HTMLElement>('#connected')!;
const remote = document.querySelector<HTMLButtonElement>('#remote')!;
const projectIcon = document.querySelector<HTMLTemplateElement>('#project-icon')!;

function tile(list: HTMLElement, name: string, action: () => void | Promise<void>, state: string) {
    const button = document.createElement('button');
    button.append(projectIcon.content.cloneNode(true), name);
    const label = document.createElement('span');
    label.textContent = state;
    button.append(label);
    button.onclick = () => run(action);
    list.append(button);
    return button;
}

const remoteTiles = new Map<string, HTMLDivElement | WorkspaceFrame>();
const account = new PlatformAccount(VSWORK_DEV ? 'http://localhost:8000' : location.origin);
const launcher = document.querySelector<HTMLElement>('#launcher')!;
const host = window.frameElement;
function organization() {
    return host?.getAttribute('data-organization') ?? '';
}

function syncLauncher() {
    const selected = organization();
    const memberships = host?.getAttribute('data-organizations')?.split(' ');
    for (const button of connected.querySelectorAll('button')) {
        const owner = button.dataset.organization ?? '';
        button.hidden = (memberships?.includes(owner) ? owner : '') !== selected;
    }
    if (host && (host.getAttribute('data-connect') === 'true') === form.hidden) {
        if (form.hidden) remote.click();
        else showConnection();
    }
}

void account.refresh();
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void account.refresh();
});
launcher.hidden = false;
let current: HTMLElement = launcher;

function activate(frame: HTMLElement) {
    current.hidden = true;
    host?.toggleAttribute('data-workspace', frame !== launcher);
    current = frame;
    current.hidden = false;
    document.title = `${frame.title || 'Connected editors'} — VSWork`;
    if (frame instanceof HTMLIFrameElement) frame.contentWindow?.focus();
}

function showConnection(origin?: string) {
    if (host && (host.getAttribute('data-connect') === 'true') !== !!origin) {
        host.setAttribute('data-connect', String(!!origin));
        host.dispatchEvent(new Event('input', { bubbles: true }));
    }
    alert.hidden = true;
    token.value = '';
    form.hidden = !origin;
    projects.hidden = !!origin;
    if (origin) {
        address.value = origin;
        token.focus();
    } else remote.focus();
}
remote.onclick = () => {
    showConnection(address.defaultValue);
    address.select();
};
document.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => showConnection();

if (host) {
    const observer = new MutationObserver(syncLauncher);
    observer.observe(host, {
        attributes: true,
        attributeFilter: ['data-organization', 'data-organizations', 'data-connect']
    });
    window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
    syncLauncher();
}

const recentKey = 'vswork.recentServers';
function remember() {
    try {
        localStorage.setItem(recentKey, JSON.stringify([...remoteTiles.keys()]));
    } catch {
        // Browsers can disable persistent storage.
    }
}

function recent(origin: string) {
    const host = new URL(origin).host;
    const button = tile(choices, host, () => showConnection(origin), 'Sign in');
    button.title = origin;
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.textContent = '×';
    remove.title = `Forget ${host}`;
    remove.setAttribute('aria-label', remove.title);
    remove.onclick = () => {
        group.remove();
        remoteTiles.delete(origin);
        remember();
    };
    const group = document.createElement('div');
    group.className = 'recent';
    button.replaceWith(group);
    group.append(button, remove);
    remoteTiles.set(origin, group);
}

try {
    const origins: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
    if (Array.isArray(origins)) {
        for (const origin of origins) {
            if (typeof origin === 'string' && origin === endpoint(origin) && !remoteTiles.has(origin)) recent(origin);
        }
    }
} catch {
    // Ignore unavailable or corrupt browser storage.
}

async function bootWorkspace(frame: WorkspaceFrame, session: Session) {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const timer = setTimeout(() => reject(new Error('Workspace startup timed out.')), 30000);
    frame.boot = (start) => void start(session).then(resolve, reject);
    if (VSWORK_DEV) {
        let dirty: (() => boolean) | undefined;
        session.onReady = (hasDirty) => {
            dirty = hasDirty;
        };
        frame.reload = () => {
            if (!dirty || dirty()) {
                console.info(`Skipped live reload of ${frame.title}: project is starting or has unsaved changes.`);
                return;
            }
            dirty = undefined;
            frame.boot = (start) =>
                void start(session).catch((error) => {
                    session.projects();
                    alert.textContent = String(error);
                    alert.hidden = false;
                });
            frame.contentWindow?.location.reload();
        };
    }
    try {
        document.body.append(frame);
        await promise;
    } catch (error) {
        frame.remove();
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

async function launch(project: Project, organizationId: string) {
    status.textContent = 'Opening…';
    const frame: WorkspaceFrame = document.createElement('iframe');
    frame.account = account;
    const {
        origin,
        workspace: { name }
    } = project;
    const host = new URL(origin).host;
    frame.title = `${name} (${host})`;
    frame.hidden = true;
    frame.src = location.pathname;
    let button: HTMLButtonElement | undefined;
    const showProjects = () => {
        showConnection();
        syncLauncher();
        activate(launcher);
        button?.focus();
    };
    const close = () => {
        if (!confirm(`Close ${name}? Unsaved edits will be lost.`)) return;
        showProjects();
        frame.remove();
        button?.remove();
        recent(origin);
    };
    let online = true;
    const state = () => `${host} · ${online ? 'Connected' : 'Offline'}`;
    await bootWorkspace(frame, {
        project,
        projects: showProjects,
        close,
        connected(value) {
            online = value;
            if (button) button.querySelector('span')!.textContent = state();
        }
    });
    button = tile(connected, name, () => activate(frame), state());
    button.dataset.organization = organizationId;
    button.hidden = organizationId !== organization();
    remoteTiles.get(origin)?.remove();
    remoteTiles.set(origin, frame);
    remember();
    showConnection();
    activate(frame);
}

form.onsubmit = (event) => {
    event.preventDefault();
    void run(async () => {
        const origin = endpoint(address.value);
        const existing = remoteTiles.get(origin);
        if (existing instanceof HTMLIFrameElement) {
            showConnection();
            activate(existing);
            return;
        }
        const secret = token.value;
        const organizationId = organization();
        const workspace = await discover(origin, secret);
        await launch({ origin, secret, workspace }, organizationId);
    });
};
