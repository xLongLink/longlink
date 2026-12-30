import type { WorkspaceFrame } from './client';
import { discover, endpoint } from './connection';
import type { Project } from './workbench';

const address = document.querySelector<HTMLInputElement>('#address')!;
const token = document.querySelector<HTMLInputElement>('#token')!;
const form = document.querySelector('form')!;
const projects = document.querySelector<HTMLElement>('#projects')!;
const status = document.querySelector<HTMLElement>('#status')!;
const alert = document.querySelector<HTMLElement>('#error')!;
let busy = false;

async function run(action: () => Promise<void>) {
    if (busy) {
        return;
    }
    busy = true;
    alert.hidden = true;
    try {
        await action();
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        alert.textContent = error instanceof Error ? error.message : 'Request failed.';
        alert.hidden = false;
    } finally {
        status.textContent = '';
        busy = false;
    }
}

const choices = document.querySelector<HTMLElement>('#choices')!;
const folder = document.querySelector<HTMLButtonElement>('#folder')!;
const remote = document.querySelector<HTMLButtonElement>('#remote')!;

function tile(name: string, action: () => Promise<void>, state: string) {
    const button = document.createElement('button');
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = Array.from(name)[0]?.toUpperCase() ?? '';
    button.append(icon, name);
    if (state) {
        const label = document.createElement('span');
        label.textContent = state;
        button.append(label);
    }
    button.onclick = () => run(action);
    choices.insertBefore(button, folder);
    return button;
}

async function openFolder(handle: FileSystemDirectoryHandle | File[]) {
    if (Array.isArray(handle)) {
        if (!handle.length) return;
        if (handle.length > 10000 || handle.reduce((total, file) => total + file.size, 0) > 128 * 1024 * 1024) {
            throw new Error('For folders over 128 MiB or 10,000 files, connect to a workspace server.');
        }
        const snapshot = crypto.randomUUID();
        return launch(snapshot, { snapshot, name: handle[0].webkitRelativePath.split('/')[0], handle });
    }
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
        throw new Error('Allow folder access to open this project.');
    }
    await foldersLoaded;
    for (const [path, entry] of localFolders) {
        if (!(await handle.isSameEntry(entry.handle))) continue;
        if (entry.frame) return activate(entry.frame);
        return launch(path, { handle, path });
    }
    let path = `/${handle.name}`;
    for (let i = 1; localFolders.has(path); i++) path = `/${handle.name}-${i}`;
    await launch(path, { handle, path });
}

if (typeof window.showDirectoryPicker === 'function') {
    folder.onclick = () => run(async () => openFolder(await window.showDirectoryPicker({ mode: 'readwrite' })));
} else {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.webkitdirectory = true;
    picker.onchange = () => run(() => openFolder(Array.from(picker.files ?? [])));
    const mode = document.createElement('span');
    mode.textContent = 'Read-only';
    folder.append(mode);
    folder.onclick = () => picker.click();
}

// Reuse directory permissions remembered by the workbench's HTML file provider.
async function recentFolders() {
    if (
        typeof window.showDirectoryPicker !== 'function' ||
        !(await indexedDB.databases()).some((db) => db.name === 'vscode-web-db')
    )
        return;
    await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vscode-web-db');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            const store = 'vscode-filehandles-store';
            if (db.objectStoreNames.contains(store)) {
                const cursor = db.transaction(store).objectStore(store).openCursor();
                cursor.onerror = () => reject(cursor.error);
                cursor.onsuccess = () => {
                    const item = cursor.result;
                    if (!item) return resolve();
                    if (typeof item.key === 'string' && item.value instanceof FileSystemDirectoryHandle) {
                        rememberFolder(item.key, item.value);
                    }
                    item.continue();
                };
            } else resolve();
            db.close();
        };
    });
}

function rememberFolder(path: string, handle: FileSystemDirectoryHandle) {
    const entry: LocalFolder = {
        handle,
        button: tile(path.slice(1), async () => entry.frame ? activate(entry.frame) : openFolder(handle), 'Local')
    };
    localFolders.set(path, entry);
    return entry;
}

interface LocalFolder {
    handle: FileSystemDirectoryHandle;
    button: HTMLButtonElement;
    frame?: WorkspaceFrame;
}
const localFolders = new Map<string, LocalFolder>();
const remoteTiles = new Map<string, HTMLDivElement | WorkspaceFrame>();
const launcher = document.createElement('iframe');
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
    showConnection(location.hostname === 'www.longlink.dev' ? 'https://ide.longlink.dev' : address.defaultValue);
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
    const button = tile(host, async () => showConnection(origin), 'Sign in');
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
const foldersLoaded = recentFolders().catch(() => {});

async function launch(key: string, project: Project) {
    status.textContent = 'Opening…';
    const frame: WorkspaceFrame = document.createElement('iframe');
    const name = 'origin' in project ? project.workspace.name : 'path' in project ? project.path.slice(1) : project.name;
    const host = 'origin' in project ? new URL(project.origin).host : 'Local';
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
        if ('path' in project) {
            delete localFolders.get(key)!.frame;
        } else {
            button?.remove();
            if ('origin' in project) recent(key);
        }
    };
    let online = true;
    const state = () => `${host} · ${online ? 'Connected' : 'Offline'}`;
    try {
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Workspace startup timed out.')), 30000);
            let dirty: (() => boolean) | undefined;
            const boot: NonNullable<WorkspaceFrame['boot']> = (start) => {
                delete frame.boot;
                start({
                    project,
                    onReady: VSWORK_DEV ? hasDirty => { dirty = hasDirty; } : undefined,
                    projects: showProjects,
                    close,
                    connected(value) {
                        online = value;
                        if (button) button.querySelector('span')!.textContent = state();
                    }
                })
                    .then(resolve, error => {
                        if (button) {
                            showProjects();
                            alert.textContent = String(error);
                            alert.hidden = false;
                        }
                        reject(error);
                    })
                    .finally(() => clearTimeout(timer));
            };
            frame.boot = boot;
            if (VSWORK_DEV) {
                frame.reload = () => {
                    if (!dirty || dirty()) {
                        console.info(`Skipped live reload of ${name}: project is starting or has unsaved changes.`);
                        return;
                    }
                    dirty = undefined;
                    frame.boot = boot;
                    frame.contentWindow?.location.reload();
                };
            }
            document.body.append(frame);
        });
    } catch (error) {
        frame.remove();
        throw error;
    }
    if ('path' in project) {
        const local = localFolders.get(key) ?? rememberFolder(key, project.handle);
        local.frame = frame;
        button = local.button;
    } else {
        button = tile(name, async () => activate(frame), 'origin' in project ? state() : host);
        if ('origin' in project) {
            remoteTiles.get(key)?.remove();
            remoteTiles.set(key, frame);
            remember();
        }
    }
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
        await launch(origin, { origin, secret, workspace });
    });
};
