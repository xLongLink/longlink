import { Button, Empty, Field, Heading, Input, Stack, Text } from '@xlonglink/core/ui';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { discover, endpoint } from '../../../editor/src/discovery';
import type { Project } from '../../../editor/src/session';
import Workspace from './workspace';

const recentKey = 'vswork.recentServers';
const defaultAddress = 'http://127.0.0.1:8787';

function recentServers() {
    const servers = new Set<string>();
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
        if (Array.isArray(saved)) {
            for (const address of saved) {
                if (typeof address === 'string' && endpoint(address) === address) servers.add(address);
            }
        }
    } catch {
        // Storage may be disabled or contain invalid addresses.
    }
    return [...servers];
}

interface ConnectionProps {
    home: boolean;
    organization: string;
    organizations: string[];
}

type Editor = { project: Project; organization: string; online?: boolean };

export default function Connections({ home, organization, organizations }: ConnectionProps) {
    const { hash, search, state } = useLocation();
    const navigate = useNavigate();
    const [editors, setEditors] = useState<Editor[]>([]);
    const [active, setActive] = useState<string>();
    const [recent, setRecent] = useState(recentServers);
    const [error, setError] = useState('');
    const visible = editors.filter(
        (item) => (organizations.includes(item.organization) ? item.organization : '') === organization
    );
    const current = home && hash !== '#connect' && visible.find((item) => item.project.origin === active);
    const available = recent.filter((origin) => !editors.some((item) => item.project.origin === origin));

    function remember(origins: string[]) {
        setRecent(origins);
        try {
            localStorage.setItem(recentKey, JSON.stringify(origins));
        } catch {
            // Connections also work without persistent storage.
        }
    }

    function showForm(origin?: string) {
        setError('');
        void navigate({ search, hash: '#connect' }, { state: origin });
    }

    function open(origin: string, project?: Project) {
        if (!project && !visible.some((item) => item.project.origin === origin)) {
            setError('This server is already open in another organization. Switch organizations to return to it.');
            void navigate({ search, hash: '' }, { replace: true });
            return;
        }
        if (project) {
            setEditors((items) => [...items, { project, organization }]);
            if (!recent.includes(origin)) remember([...recent, origin]);
        }
        setError('');
        setActive(origin);
        void navigate({ search, hash: '' }, { replace: true });
    }

    function close(project: Project, message?: string) {
        setEditors((items) => items.filter((item) => item.project !== project));
        setActive((value) => (value === project.origin ? undefined : value));
        if (message) setError(message);
    }

    return (
        <>
            {home && !current && (
                <main data-editor-settings="">
                    <title>Connected editors | LongLink</title>
                    {hash === '#connect' ? (
                        <ConnectionForm
                            key={organization}
                            address={typeof state === 'string' ? state : defaultAddress}
                            editors={editors}
                            onOpen={open}
                            onCancel={() => void navigate({ search, hash: '' }, { replace: true })}
                        />
                    ) : (
                        <Stack gap={4}>
                            <Stack direction="horizontal" align="center" justify="between" wrap="wrap" gap={3}>
                                <Heading level={1}>Connected editors</Heading>
                                <Button size="sm" onClick={() => showForm()}>
                                    <i aria-hidden className="codicon codicon-add" />
                                    Connect to Server
                                </Button>
                            </Stack>
                            <div className="grid border-t">
                                {!visible.length && <Empty title="No connected editors" />}
                                {visible.map(({ project, online }) => (
                                    <button
                                        key={project.origin}
                                        className="flex cursor-pointer items-center gap-3 border-b p-3 text-left hover:bg-muted"
                                        onClick={() => setActive(project.origin)}
                                    >
                                        <i aria-hidden className="codicon codicon-folder" />
                                        <span className="min-w-0 flex-1 truncate">{project.workspace.name}</span>
                                        <Text size="xs" tone="muted">
                                            {new URL(project.origin).host} · {online ? 'Connected' : 'Offline'}
                                        </Text>
                                    </button>
                                ))}
                            </div>
                            {!!available.length && (
                                <Stack gap={1}>
                                    <Heading level={3}>Recent servers on this device</Heading>
                                    {available.map((origin) => {
                                        const host = new URL(origin).host;
                                        return (
                                            <div key={origin} className="flex items-center gap-1">
                                                <button
                                                    title={origin}
                                                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-3 hover:bg-muted"
                                                    onClick={() => showForm(origin)}
                                                >
                                                    <i aria-hidden className="codicon codicon-server" />
                                                    <span className="flex-1 truncate text-left">{host}</span>
                                                    <Text size="xs" tone="muted">
                                                        Sign in
                                                    </Text>
                                                </button>
                                                <Button
                                                    size="icon-sm"
                                                    variant="ghost"
                                                    aria-label={`Forget ${host}`}
                                                    onClick={() => remember(recent.filter((value) => value !== origin))}
                                                >
                                                    <i aria-hidden className="codicon codicon-close" />
                                                </Button>
                                            </div>
                                        );
                                    })}
                                </Stack>
                            )}
                            {error && (
                                <Text role="alert" tone="destructive">
                                    {error}
                                </Text>
                            )}
                        </Stack>
                    )}
                </main>
            )}
            {current && current.online === undefined && (
                <main data-editor-settings="" role="status">
                    Opening…
                </main>
            )}
            {editors.map(({ project }) => (
                <Workspace
                    key={project.origin}
                    project={project}
                    active={!!current && current.project === project}
                    onSwitch={() => setActive(undefined)}
                    onClose={(message) => close(project, message)}
                    onConnection={(online) =>
                        setEditors((items) =>
                            items.map((item) => (item.project === project ? { ...item, online } : item))
                        )
                    }
                />
            ))}
        </>
    );
}

interface FormProps {
    address: string;
    editors: Editor[];
    onOpen: (origin: string, project?: Project) => void;
    onCancel: () => void;
}

function ConnectionForm({ address, editors, onOpen, onCancel }: FormProps) {
    const [error, setError] = useState('');
    const [request, setRequest] = useState<AbortController>();
    useEffect(() => () => request?.abort(), [request]);
    async function connect(form: HTMLFormElement) {
        if (request) return;
        const controller = new AbortController();
        setRequest(controller);
        setError('');
        try {
            const values = new FormData(form);
            const origin = endpoint(String(values.get('address')));
            const existing = editors.find((item) => item.project.origin === origin);
            if (existing) {
                onOpen(origin);
                return;
            }
            const secret = String(values.get('token'));
            const workspace = await discover(origin, secret, controller.signal);
            if (!controller.signal.aborted) onOpen(origin, { origin, secret, workspace });
        } catch (cause) {
            if (controller.signal.aborted) return;
            setError(cause instanceof Error ? cause.message : 'Connection failed.');
            setRequest(undefined);
        }
    }
    return (
        <form
            className="mx-auto max-w-md"
            onSubmit={(event) => {
                event.preventDefault();
                void connect(event.currentTarget);
            }}
        >
            <Stack gap={4}>
                <Heading level={1}>Connect to a server</Heading>
                <details>
                    <summary className="cursor-pointer text-primary">
                        Install the local server on Linux or macOS
                    </summary>
                    <div className="mt-2 grid gap-2">
                        <p>Run in a terminal:</p>
                        <code className="select-all bg-muted p-2 break-all">
                            curl -fsSL https://longlink.dev/editor/install.sh | sh
                        </code>
                        <p>In a trusted project folder, run:</p>
                        <code className="select-all bg-muted p-2 break-all">~/.local/bin/longlink-ide .</code>
                        <p>
                            Keep the terminal open and paste the session token below. Anyone with the token can access
                            your files.
                        </p>
                    </div>
                </details>
                <Field label="API address" name="address" required>
                    <Input type="url" defaultValue={address} readOnly={!!request} />
                </Field>
                <Field label="Access token" name="token" required>
                    <Input type="password" autoComplete="off" readOnly={!!request} />
                </Field>
                {error && (
                    <Text role="alert" tone="destructive">
                        {error}
                    </Text>
                )}
                <Stack direction="horizontal" gap={2} justify="end">
                    <Button type="button" variant="outline" onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button type="submit" disabled={!!request}>
                        {request ? 'Connecting…' : 'Connect'}
                    </Button>
                </Stack>
            </Stack>
        </form>
    );
}
