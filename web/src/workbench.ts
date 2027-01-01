import { Connection, workspaceChats } from '@/connection';
import { type Engine, type Resource, workspaceFiles } from '@/files';
import { workspaceGit } from '@/git';
import type { DiffRequest } from '@/protocol';
import type { Project, Session, UntitledSession } from '@/session';
import { workspaceTerminals } from '@/terminal';
import type { ICommand } from '@/vs/workbench/browser/web.api';

async function loadEngine(): Promise<Engine> {
    const out = new URL('./out/', location.href).href;
    Object.assign(globalThis, { _VSCODE_FILE_ROOT: out });
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = out + 'vs/workbench/workbench.web.main.internal.css';
    const styles = new Promise<void>((resolve, reject) => {
        style.onload = () => resolve();
        style.onerror = () => reject(new Error('Could not load the workbench stylesheet.'));
        document.head.append(style);
    });
    const [mod] = await Promise.all([
        import(out + 'nls.messages.js').then(
            (): Promise<unknown> => import(out + 'vs/workbench/workbench.web.main.internal.js')
        ),
        styles
    ]);
    if (
        !mod ||
        typeof mod !== 'object' ||
        !('files' in mod) ||
        !('create' in mod) ||
        typeof mod.create !== 'function'
    ) {
        throw new Error('Rebuild the VSWork browser runtime for API support.');
    }
    return mod as Engine;
}

async function recoveryClient(key: string): Promise<string> {
    const saved = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    const id = saved ?? crypto.randomUUID();
    const acquired = Promise.withResolvers<boolean>();
    void navigator.locks
        .request(`recovery:${id}`, { ifAvailable: true }, async (lock) => {
            acquired.resolve(!!lock);
            if (lock) await new Promise((resolve) => window.addEventListener('pagehide', resolve, { once: true }));
        })
        .catch(acquired.reject);
    if (!(await acquired.promise)) {
        sessionStorage.setItem(key, crypto.randomUUID());
        return recoveryClient(key);
    }
    if (!saved) localStorage.setItem(key, id);
    sessionStorage.setItem(key, id);
    return id;
}

const defaults = {
    'window.autoDetectColorScheme': true,
    'window.commandCenter': false,
    'window.menuBarVisibility': 'hidden',
    'workbench.layoutControl.enabled': false,
    'files.autoSave': 'off'
};

export async function open(session: Session | UntitledSession) {
    const engine = await loadEngine();
    if (!('project' in session)) {
        const { account, projects } = session;
        const folderUri = engine.URI.from({ scheme: 'tmp', authority: '', path: '/Untitled' });
        const changed = new engine.Emitter<void>();
        const update = () => changed.fire();
        account.addEventListener('change', update);
        window.addEventListener('pagehide', () => account.removeEventListener('change', update), { once: true });
        const command = {
            id: 'vswork.projects',
            label: 'Switch Project',
            handler: () => (account.user ? projects() : account.signIn())
        };
        engine.create(document.body, {
            platformAccount: account,
            workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
            configurationDefaults: {
                ...defaults,
                'workbench.localHistory.enabled': false,
                'workbench.startupEditor': 'newUntitledFile',
                'workbench.editor.restoreViewState': false,
                'files.hotExit': 'off'
            },
            commands: [command],
            windowIndicator: {
                get label() {
                    return account.user ? '$(multiple-windows) Switch Project' : '$(account) Sign in';
                },
                get tooltip() {
                    return account.user ? 'Switch Project' : 'Sign in';
                },
                command: command.id,
                onDidChange: changed.event
            },
            onReady: session.onReady
        });
        return;
    }
    const { project } = session;
    const remote = await connectWorkspace(engine, project, session.connected);
    if (!remote) return;
    const { origin, secret, workspace } = project;
    const { folderUri, credentials, files, connection, reconnect, current } = remote;
    const key = `vswork.recovery:${origin}/${workspace.name}/${session.account.user?.id ?? ''}`;
    const client = await recoveryClient(key);
    const recoveryRoot = engine.URI.from({
        scheme: 'vswork-recovery',
        authority: folderUri.authority,
        path: '/backups'
    });
    const recovery = workspaceFiles(engine, recoveryRoot, () => connection().recovery(client));
    const terminals = workspace.terminal ? workspaceTerminals(engine, origin, credentials, current) : undefined;
    start(engine, folderUri, session, {
        // Avoid launching an extra default shell while the saved panel is being restored.
        configurationDefaults: {
            ...defaults,
            'workbench.startupEditor': 'none',
            'terminal.integrated.enablePersistentSessions': false,
            ...(terminals?.restoring && { 'terminal.integrated.hideOnStartup': 'whenEmpty' })
        },
        workspaceFileSystem: files.provider,
        workspaceRecovery: { root: recoveryRoot, provider: recovery.provider },
        workspaceConfiguration: files.configuration,
        async workspaceDiff(input: DiffRequest) {
            const socket = connection();
            const result = await socket.diff(input);
            return current() === socket ? result : undefined;
        },
        workspaceChats: workspaceChats(origin, secret, workspace.chats),
        workspaceGit: workspace.terminal ? workspaceGit(connection, files.relative) : undefined,
        filmMedia: files.filmMedia,
        workspaceSearch: files.find,
        workspaceSymbols: files.symbols,
        workspacePackages: files.packages,
        workspaceLanguages: connection,
        importDocument(resource: Resource, spreadsheet: boolean) {
            const format = resource.path.slice(resource.path.lastIndexOf('.') + 1).toLowerCase();
            if (workspace.importFormats?.includes(format)) return files.importDocument(resource);
            if (spreadsheet)
                throw new Error('Configure VSWORK_GRIDCRAFT on the workspace server to import spreadsheets.');
            return undefined;
        },
        workspaceTerminal: terminals?.create,
        workspaceProcesses: terminals?.manager,
        commands: [
            { id: 'vswork.disconnect', label: 'VSWork: Disconnect', handler: session.close },
            { id: 'vswork.reconnect', label: 'VSWork: Reconnect', handler: reconnect },
            {
                id: 'vswork.connect',
                label: 'VSWork: Connect in New Window',
                handler: () => window.open('./', '_blank', 'noopener')
            }
        ] satisfies ICommand[]
    });
    void terminals
        ?.restore()
        .catch(() =>
            engine.window.showInformationMessage(
                'Could not restore terminals. Use Terminal: Manage Workspace Processes to reconnect.'
            )
        );
}

async function connectWorkspace(
    engine: Engine,
    { origin, secret, workspace }: Project,
    connected: Session['connected']
) {
    const { name } = workspace;
    const credentials = { token: secret, workspace: name };
    let active: Connection | undefined;
    const authority = new URL(origin).host;
    const folderUri = engine.URI.from({ scheme: 'vswork', authority, path: '/' + name });
    function connection() {
        if (!active) {
            throw new Error('Workspace disconnected.');
        }
        return active;
    }
    const files = workspaceFiles(engine, folderUri, connection);

    let connecting: Promise<void> | undefined;
    let lastRetry = 0;
    let closed = false;
    window.addEventListener('pagehide', (event) => {
        if (event.persisted) return;
        closed = true;
    });
    function reconnect() {
        if (active || closed) return Promise.resolve();
        connecting ??= connect(true).finally(() => {
            connecting = undefined;
        });
        return connecting;
    }

    async function connect(refresh: boolean) {
        const socket = new Connection(origin, credentials, (event) => {
            if (closed || active !== socket) return;
            active = undefined;
            connected(false);
            const message = `Workspace disconnected (${event.code}). ${event.reason}`;
            if (event.code === 1006 && Date.now() - lastRetry > 15000) {
                lastRetry = Date.now();
                void reconnect().catch(() => offerReconnect(message));
            } else {
                void offerReconnect(message);
            }
        });
        try {
            const missed: Parameters<typeof files.onChange>[] = [];
            socket.onChange = (...change) => missed.push(change);
            const initial = await socket.initial;
            if (!('entries' in initial)) {
                throw new Error('Invalid workspace response.');
            }
            const publish = refresh && !closed ? await files.refresh(socket) : undefined;
            if (closed) {
                socket.close();
                return;
            }
            active = socket;
            socket.onChange = files.onChange;
            publish?.();
            for (const change of missed) files.onChange(...change);
            connected(true);
        } catch (error) {
            socket.close();
            throw error;
        }
    }

    async function offerReconnect(message: string) {
        while (!closed && !active && (await engine.window.showInformationMessage(message, 'Reconnect'))) {
            try {
                await reconnect();
            } catch {
                message = 'Unable to reconnect.';
            }
        }
    }

    await connect(false);
    if (closed) return;
    return { folderUri, credentials, files, connection, reconnect, current: () => active };
}

function start<T extends { commands: object[] }>(engine: Engine, folderUri: Resource, session: Session, options: T) {
    const switchProject = { id: 'vswork.projects', label: 'Switch Project', handler: session.projects };
    const location = folderUri.authority;
    engine.create(document.body, {
        platformAccount: session.account,
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        ...options,
        commands: [switchProject, ...options.commands],
        windowIndicator: {
            label: '$(multiple-windows)',
            tooltip: `${switchProject.label} — ${location}`,
            command: switchProject.id
        },
        onReady: session.onReady
    });
}
