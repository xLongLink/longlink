import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { useCurrentUser } from '@/platform/hooks/use-user';
import { canMaintain } from '@/platform/permissions';
import type { Session, WorkspaceWindow } from '@/session';

import { type Membership, WorkspaceSolutionDialog, workspaceSolutions } from './solutions';

interface WorkspaceProps {
    project: Session['project'];
    account: Session['account'];
    membership?: Membership;
    active: boolean;
    onSwitch: () => void;
    onClose: (error?: string) => void;
    onConnection: (online: boolean) => void;
}

export default function Workspace({
    project,
    account,
    membership,
    active,
    onSwitch,
    onClose,
    onConnection
}: WorkspaceProps) {
    const [created, setCreated] = useState<(id: string) => void>();
    const { data: user } = useCurrentUser();
    const frame = useRef<HTMLIFrameElement>(null);
    const [ready, setReady] = useState(false);
    const timeout = useEffectEvent(() => onClose('Workspace startup timed out.'));
    useEffect(() => {
        if (ready) return;
        const timer = window.setTimeout(() => timeout(), 30000);
        return () => window.clearTimeout(timer);
    }, [ready]);
    useEffect(() => {
        if (active && ready) frame.current?.contentWindow?.focus();
    }, [active, ready]);

    const { name } = project.workspace;
    const title = `${name} (${new URL(project.origin).host})`;
    async function start() {
        setReady(false);
        const target = frame.current?.contentWindow as WorkspaceWindow | null;
        if (!target?.startWorkspace) {
            onClose('Could not load the workspace.');
            return;
        }
        try {
            await target.startWorkspace({
                project,
                account,
                projects: onSwitch,
                solutions:
                    user && membership
                        ? workspaceSolutions(user.id, membership, project, (callback) => setCreated(() => callback))
                        : undefined,
                connected: onConnection,
                close() {
                    if (confirm(`Close ${name}? Unsaved edits will be lost.`)) onClose();
                }
            });
            setReady(true);
        } catch (error) {
            if (frame.current) onClose(error instanceof Error ? error.message : 'Could not open the workspace.');
        }
    }

    return (
        <>
            {active && <title>{title} | LongLink</title>}
            <iframe
                ref={frame}
                data-workspace=""
                title={title}
                hidden={!active || !ready}
                src="/editor/workspace.html"
                onLoad={() => void start()}
            />
            {active && created && user && membership && canMaintain(membership.role) && (
                <WorkspaceSolutionDialog
                    project={project}
                    membership={membership}
                    onCreated={created}
                    onClose={() => setCreated(undefined)}
                />
            )}
        </>
    );
}
