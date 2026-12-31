import type { WorkspaceFrame } from './client';
import { Connection, workspaceChats } from './connection';
import { type Engine, type Resource, workspaceFiles } from './files';
import { workspaceGit } from './git';
import type { DiffRequest, Workspace } from './protocol';
import { workspaceTerminals } from './terminal';
import type { ICommand } from './vs/workbench/browser/web.api';

export type Project = { origin: string; secret: string; workspace: Workspace };
export interface Session {
    project: Project;
    projects: () => void;
    close: () => void;
    connected: (value: boolean) => void;
    onReady?: (hasDirty: () => boolean) => void;
}

export const configurationDefaults = {
    'window.autoDetectColorScheme': true,
    'window.commandCenter': false,
    'window.menuBarVisibility': 'hidden',
    'workbench.layoutControl.enabled': false,
    'workbench.startupEditor': 'none',
    'terminal.integrated.enablePersistentSessions': false
};
export async function loadEngine(): Promise<Engine> {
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
    document.querySelector('#project-styles')?.remove();
    document.body.replaceChildren();
    return mod as Engine;
}

export async function open(session: Session) {
    const engine = await loadEngine();
    const { project } = session;
    const remote = await connectWorkspace(engine, project, session.connected);
    if (!remote) return;
    const { origin, secret, workspace } = project;
    const { folderUri, credentials, files, connection, reconnect, current } = remote;
    const terminals = workspace.terminal ? workspaceTerminals(engine, origin, credentials, current) : undefined;
    start(engine, folderUri, session, {
        // Avoid launching an extra default shell while the saved panel is being restored.
        configurationDefaults: terminals?.restoring
            ? { ...configurationDefaults, 'terminal.integrated.hideOnStartup': 'whenEmpty' }
            : configurationDefaults,
        workspaceFileSystem: files.provider,
        workspaceConfiguration: files.configuration,
        workspaceDiff: (input: DiffRequest) => connection().diff(input),
        workspaceChats: workspaceChats(origin, secret, workspace.chats),
        workspaceGit: workspace.terminal ? workspaceGit(connection, files.relative) : undefined,
        filmMedia: files.filmMedia,
        workspaceSearch: files.find,
        workspaceSymbols: files.symbols,
        workspacePackages: files.packages,
        workspaceLanguages: connection,
        importSpreadsheet: workspace.gridcraft ? files.importSpreadsheet : undefined,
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
        platformAccount: (window.frameElement as WorkspaceFrame | null)?.account,
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        configurationDefaults,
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
