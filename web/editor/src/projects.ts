import { Avatar, Style } from '@dicebear/core';
import waves from '@dicebear/styles/waves.json' with { type: 'json' };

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
const organization = document.querySelector<HTMLSelectElement>('#organization select')!;
const orgName = document.querySelector<HTMLElement>('#organization strong')!;
const orgType = document.querySelector<HTMLElement>('#organization small')!;
const orgAvatar = document.querySelector<HTMLImageElement>('#organization img')!;
const style = new Style(waves);
const launcher = document.querySelector<HTMLElement>('#launcher')!;
const main = document.querySelector('main')!;
const sections = document.querySelector<HTMLElement>('#sections')!;
const editors = document.querySelector<HTMLButtonElement>('#editors')!;
const addServer = document.querySelector<HTMLButtonElement>('#add-server')!;
const settings = document.querySelector<HTMLIFrameElement>('#settings')!;
const options = document.querySelector<HTMLElement>('#options')!;
const activities = launcher.querySelectorAll<HTMLButtonElement>('nav button[aria-controls]');
const narrow = matchMedia('(max-width: 680px)');
let selected: string | undefined;

function showOptions(active?: HTMLButtonElement) {
    options.hidden = !active;
    for (const button of activities) {
        button.setAttribute('aria-expanded', String(button === active));
        document.getElementById(button.getAttribute('aria-controls')!)!.hidden = button !== active;
    }
}

for (const button of activities) {
    button.onclick = () => showOptions(button.getAttribute('aria-expanded') === 'true' ? undefined : button);
}
if (narrow.matches) showOptions();

function navigate(button: HTMLButtonElement) {
    const panel = button.dataset.panel;
    if (narrow.matches) showOptions();
    launcher.querySelector('[aria-current]')?.removeAttribute('aria-current');
    button.setAttribute('aria-current', 'page');
    main.hidden = !!panel;
    settings.hidden = !panel;
    if (panel && selected) {
        token.value = '';
        form.hidden = true;
        settings.src = `/orgs/${encodeURIComponent(selected)}/settings?view=editor#${panel}`;
    } else {
        settings.removeAttribute('src');
        if (button === addServer) remote.click();
        else showConnection();
    }
}

for (const button of options.querySelectorAll<HTMLButtonElement>('button')) {
    button.onclick = () => navigate(button);
}

function showOrganization() {
    const changed = selected !== organization.value;
    selected = organization.value;
    sections.hidden = !selected;
    if (changed) {
        showOptions(narrow.matches ? undefined : activities[0]);
        if (!settings.hidden) navigate(editors);
    }
    const name = organization.selectedOptions[0].text;
    orgName.textContent = name;
    orgType.textContent = selected ? 'Organization' : 'Local';
    orgAvatar.src = new Avatar(style, { seed: name }).toDataUri();
    for (const button of connected.querySelectorAll('button')) {
        const owner = account.organizations.find((org) => org.id === button.dataset.organization);
        button.hidden = (owner?.id ?? '') !== selected;
    }
}

function updateOrganizations() {
    const memberships = account.organizations.map(({ name, id }) => new Option(name, id));
    organization.replaceChildren(...memberships, new Option('This device', ''));
    if (selected !== undefined && [...organization.options].some((option) => option.value === selected)) {
        organization.value = selected;
    }
    organization.disabled = !memberships.length;
    showOrganization();
}
organization.onchange = () => {
    showOrganization();
    if (!form.hidden) showConnection();
};
const profile = document.querySelector<HTMLButtonElement>('#profile')!;
const photo = profile.querySelector('img')!;
const initials = profile.querySelector('span')!;
const menu = document.querySelector<HTMLElement>('#account-menu')!;
const signOut = menu.querySelector('button')!;
photo.onerror = () => {
    photo.hidden = true;
    initials.hidden = false;
};
signOut.onclick = async () => {
    signOut.disabled = true;
    try {
        await account.signOut();
    } catch {
        signOut.textContent = 'Retry sign out';
    } finally {
        signOut.disabled = false;
    }
};
account.addEventListener('change', () => {
    updateOrganizations();
    const user = account.user;
    profile.hidden = !user;
    if (!user) menu.hidePopover();
    const name = user?.name.trim() || user?.email || '';
    profile.title = name;
    menu.querySelector('strong')!.textContent = name;
    menu.querySelector('small')!.textContent = user?.email ?? '';
    const words = name.split(/\s+/);
    initials.textContent = (words.length > 1 ? [words[0], words[words.length - 1]] : words)
        .map((word) => Array.from(word)[0])
        .join('')
        .toUpperCase();
    photo.hidden = !user?.avatar;
    initials.hidden = !!user?.avatar;
    if (user?.avatar) photo.src = user.avatar;
    else photo.removeAttribute('src');
});
void account.refresh();
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void account.refresh();
});
launcher.hidden = false;
let current: HTMLElement = launcher;

function activate(frame: HTMLElement) {
    current.hidden = true;
    current = frame;
    current.hidden = false;
    document.title = `${frame.title || 'Connected editors'} — VSWork`;
    if (frame instanceof HTMLIFrameElement) frame.contentWindow?.focus();
}

function showConnection(origin?: string) {
    launcher.querySelector('[aria-current]')?.removeAttribute('aria-current');
    (origin ? addServer : editors).setAttribute('aria-current', 'page');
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
    frame.src = './';
    let button: HTMLButtonElement | undefined;
    const showProjects = () => {
        navigate(editors);
        showOptions(narrow.matches ? undefined : activities[0]);
        organization.value = organizationId;
        if (organization.selectedIndex < 0) organization.value = '';
        showOrganization();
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
    button.hidden = organizationId !== organization.value;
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
        const organizationId = organization.value;
        const workspace = await discover(origin, secret);
        await launch({ origin, secret, workspace }, organizationId);
    });
};
