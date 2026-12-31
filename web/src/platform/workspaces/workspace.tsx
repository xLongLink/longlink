import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { clearSessionQueries, currentUserKey } from '@/lib/react-query';
import { useCurrentUser } from '@/platform/hooks/use-user';
import { signOutAccount } from '@/platform/profile';

import type { Project, Session, WorkspaceWindow } from '../../../editor/src/session';

interface WorkspaceProps {
    project: Project;
    active: boolean;
    onSwitch: () => void;
    onClose: (error?: string) => void;
    onConnection: (online: boolean) => void;
}

export default function Workspace({ project, active, onSwitch, onClose, onConnection }: WorkspaceProps) {
    const { data: user } = useCurrentUser();
    const client = useQueryClient();
    const [account] = useState<Session['account']>(() =>
        Object.assign(new EventTarget(), {
            async signOut() {
                await signOutAccount();
                await clearSessionQueries(client, true);
                await client.cancelQueries({ queryKey: currentUserKey });
                client.setQueryData(currentUserKey, null);
            }
        })
    );
    useEffect(() => {
        const avatar = user && URL.parse(user.avatar);
        account.user = user
            ? {
                  name: user.name,
                  email: user.email,
                  avatar: avatar && ['http:', 'https:'].includes(avatar.protocol) ? avatar.href : ''
              }
            : undefined;
        account.dispatchEvent(new Event('change'));
    }, [account, user]);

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
        </>
    );
}
