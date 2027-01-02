import { URI } from '@/base/common/uri.js';
import { InMemoryFileSystemProvider } from '@/platform/files/common/inMemoryFilesystemProvider.js';
import type { Project, SampleSession, Session } from '@/workbench/browser/session.js';
import { registerSamplePreview } from '@/workbench/browser/samplePreview.js';
import * as workbench from '@/workbench/browser/web.factory.js';
import { workspaceTerminals } from '@/workbench/contrib/terminal/browser/workspaceTerminals.js';
import { workspaceFiles } from '@/workbench/services/files/browser/workspaceFiles.js';
import { Connection, workspaceChats } from '@/workbench/services/remote/browser/connection.js';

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

async function openSamples(session: SampleSession) {
    const folderUri = URI.from({ scheme: 'vswork', authority: 'samples', path: '/longlink' });
    const readme = URI.joinPath(folderUri, 'README.md');
    const index = URI.joinPath(folderUri, 'index.html');
    const files = new InMemoryFileSystemProvider();
    await files.mkdir(folderUri);
    const signIn = { id: 'vswork.signIn', label: 'Sign in to connect an IDE', handler: session.account.signIn };
    const text = `# ![](./favicon.svg) LongLink

Open your projects in a browser from any device. Your files, tools, and terminal stay on your workstation.

## Get started

1. Sign in and choose **Add workstation** to get a pairing code.
2. Follow the installation steps on your Mac or Linux machine. In your project folder, run \`~/.local/bin/longlink connect .\` and enter the code when prompted.
3. Select your project in the browser to start editing.

[Sign in to LongLink](command:${signIn.id})

---

Select **Toggle Preview** in the toolbar to edit this README or the landing page in [index.html](./index.html). Reloading resets the demo.
`;
    const encoder = new TextEncoder();
    const options = { create: true, overwrite: false, unlock: false, atomic: false } as const;
    await files.writeFile(readme, encoder.encode(text), options);
    const [favicon, page] = await Promise.all([fetch('/favicon.svg'), fetch('/sample/index.html')]);
    if (!favicon.ok || !page.ok) throw new Error('Could not load the sample workspace.');
    await files.writeFile(URI.joinPath(folderUri, 'favicon.svg'), await favicon.bytes(), options);
    await files.writeFile(index, await page.bytes(), options);
    registerSamplePreview(readme, index, signIn);
    workbench.create(document.body, {
        sampleWorkspace: true,
        platformAccount: session.account,
        workspaceProvider: {
            workspace: { folderUri },
            payload: [['openFile', index.toString()]],
            trusted: false,
            open: () => Promise.resolve(false)
        },
        workspaceFileSystem: files,
        configurationDefaults: { ...defaults, 'workbench.startupEditor': 'none' },
        windowIndicator: { label: `$(account) ${signIn.label}`, tooltip: signIn.label, command: signIn.id },
        commands: [signIn],
        onReady: session.onReady
    });
}

export async function open(session: Session | SampleSession) {
    if (!('project' in session)) return openSamples(session);
    const { project } = session;
    const remote = await connectWorkspace(project, session.connected);
    if (!remote) return;
    const { origin, workspace } = project;
    const { folderUri, credentials, files, connection, reconnect, current } = remote;
    const key = `vswork.recovery:${origin}/${workspace.name}/${session.account.user?.id ?? ''}`;
    const client = await recoveryClient(key);
    const recoveryRoot = URI.from({
        scheme: 'vswork-recovery',
        authority: folderUri.authority,
        path: '/backups'
    });
    const recovery = workspaceFiles(recoveryRoot, () => connection().recovery(client));
    const terminals = workspace.terminal ? workspaceTerminals(origin, credentials, current) : undefined;
    const switchProject = { id: 'vswork.projects', label: 'Switch Project', handler: session.projects };
    workbench.create(document.body, {
        platformAccount: session.account,
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        windowIndicator: {
            label: '$(multiple-windows)',
            tooltip: `${switchProject.label} — ${folderUri.authority}`,
            command: switchProject.id
        },
        onReady: session.onReady,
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
        async workspaceDiff(input) {
            const socket = connection();
            const result = await socket.diff(input);
            return current() === socket ? result : undefined;
        },
        workspaceChats: workspaceChats(origin, credentials, workspace.chats),
        workspaceGit: workspace.terminal
            ? (action, uri, value) => connection().git(action, uri ? files.relative(uri) : '', value)
            : undefined,
        workspaceSearch: files.find,
        workspaceSymbols: files.symbols,
        workspacePackages: files.packages,
        workspaceLanguages: connection,
        workspaceTerminal: terminals?.create,
        workspaceProcesses: terminals?.manager,
        commands: [
            switchProject,
            { id: 'vswork.disconnect', label: 'VSWork: Disconnect', handler: session.close },
            { id: 'vswork.reconnect', label: 'VSWork: Reconnect', handler: reconnect },
            {
                id: 'vswork.connect',
                label: 'VSWork: Connect in New Window',
                handler: () => window.open('./', '_blank', 'noopener')
            }
        ]
    });
    void terminals
        ?.restore()
        .catch(() =>
            workbench.window.showInformationMessage(
                'Could not restore terminals. Use Terminal: Manage Workspace Processes to reconnect.'
            )
        );
}

async function connectWorkspace(
    { origin, secret, workspace, renew }: Project,
    connected: Session['connected']
) {
    const { name } = workspace;
    const credentials = { token: secret, workspace: name };
    let active: Connection | undefined;
    const authority = new URL(origin).host;
    const folderUri = URI.from({ scheme: 'vswork', authority, path: '/' + name });
    function connection() {
        if (!active) {
            throw new Error('Workspace disconnected.');
        }
        return active;
    }
    const files = workspaceFiles(folderUri, connection);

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
        if (refresh && renew) {
            credentials.token = await renew();
            if (closed) return;
        }
        const socket = new Connection(origin, credentials, (event) => {
            if (closed || active !== socket) return;
            active = undefined;
            connected(false);
            const message = `Workspace disconnected (${event.code}). ${event.reason}`;
            if ((event.code === 1006 || (renew && event.code === 4003)) && Date.now() - lastRetry > 15000) {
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
        while (!closed && !active && (await workbench.window.showInformationMessage(message, 'Reconnect'))) {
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
