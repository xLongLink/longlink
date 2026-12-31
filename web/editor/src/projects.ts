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
const remote = document.querySelector<HTMLButtonElement>('#remote')!;

function tile(name: string, action: () => void | Promise<void>, state: string) {
    const button = document.createElement('button');
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = Array.from(name)[0]?.toUpperCase() ?? '';
    button.append(icon, name);
    const label = document.createElement('span');
    label.textContent = state;
    button.append(label);
    button.onclick = () => run(action);
    choices.insertBefore(button, remote);
    return button;
}

const remoteTiles = new Map<string, HTMLDivElement | WorkspaceFrame>();
const account = new PlatformAccount(VSWORK_DEV ? 'http://localhost:8000' : location.origin);
void account.refresh();
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void account.refresh();
});
const launcher: WorkspaceFrame = document.createElement('iframe');
launcher.account = account;
launcher.id = 'projects-window';
launcher.title = 'Projects';
launcher.src = './';
document.body.append(launcher);
let current = launcher;

function activate(frame: HTMLIFrameElement) {
    current.hidden = true;
    current = frame;
    current.hidden = false;
    document.title = `${frame.title} — VSWork`;
    frame.contentWindow?.focus();
}

function showConnection(origin?: string) {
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
    const button = tile(host, () => showConnection(origin), 'Sign in');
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

async function launch(project: Project) {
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
    frame.src = './';
    let button: HTMLButtonElement | undefined;
    const showProjects = () => {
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
    button = tile(name, () => activate(frame), state());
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
        const workspace = await discover(origin, secret);
        await launch({ origin, secret, workspace });
    });
};
