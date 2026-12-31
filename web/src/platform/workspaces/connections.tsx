import { Button, Empty, Heading, Stack, Text } from '@xlonglink/core/ui';
import { Fragment, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { discover } from '../../../editor/src/discovery';
import type { Project } from '../../../editor/src/session';
import { useWorkspaceAccount } from './account';
import ConnectionForm from './connection-form';
import { useRecentServers } from './recent-servers';
import { type Membership, WorkspaceSolutions } from './solutions';
import Workspace from './workspace';

interface ConnectionProps {
    home: boolean;
    membership?: Membership;
    organizations: string[];
}

type Editor = { project: Project; organization: string; online?: boolean };

export default function Connections({ home, membership, organizations }: ConnectionProps) {
    const organization = membership?.organization.id ?? '';
    const account = useWorkspaceAccount();
    const { hash, search, state } = useLocation();
    const navigate = useNavigate();
    const [editors, setEditors] = useState<Editor[]>([]);
    const [active, setActive] = useState<string>();
    const { recent, remember, forget } = useRecentServers();
    const [error, setError] = useState('');
    const visible = editors.filter(
        (item) => (organizations.includes(item.organization) ? item.organization : '') === organization
    );
    const current = home && hash !== '#connect' && visible.find((item) => item.project.origin === active);
    const available = recent.filter((origin) => !editors.some((item) => item.project.origin === origin));

    function showForm(origin?: string) {
        setError('');
        void navigate({ search, hash: '#connect' }, { state: origin });
    }

    async function connect(origin: string, secret: string, signal: AbortSignal) {
        const existing = editors.find((item) => item.project.origin === origin);
        if (existing && !visible.includes(existing)) {
            throw new Error(
                'This server is already open in another organization. Switch organizations to return to it.'
            );
        }
        if (!existing) {
            const workspace = await discover(origin, secret, signal);
            if (signal.aborted) return;
            const project = { origin, secret, workspace };
            setEditors((items) => [...items, { project, organization }]);
            remember(origin);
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
                            address={typeof state === 'string' ? state : undefined}
                            onConnect={connect}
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
                                    <Fragment key={project.origin}>
                                        <button
                                            className="flex cursor-pointer items-center gap-3 border-b p-3 text-left hover:bg-muted"
                                            onClick={() => setActive(project.origin)}
                                        >
                                            <i aria-hidden className="codicon codicon-folder" />
                                            <span className="min-w-0 flex-1 truncate">{project.workspace.name}</span>
                                            <Text size="xs" tone="muted">
                                                {new URL(project.origin).host} · {online ? 'Connected' : 'Offline'}
                                            </Text>
                                        </button>
                                        {membership && <WorkspaceSolutions project={project} membership={membership} />}
                                    </Fragment>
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
                                                    onClick={() => forget(origin)}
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
                    account={account}
                    membership={membership}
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
