import { useState } from 'react';

import type { WorkspaceWindow } from '@/session';
import { solution } from '@/solutions/catalog';

export default function SolutionEditor({ id, name, base }: { id: string; name: string; base: string }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <p role="alert">Could not open the solution editor.</p>;
    return (
        <>
            <title>{name} | LongLink</title>
            <iframe
                key={base}
                data-workspace=""
                className="fixed inset-0 z-10 size-full border-0"
                title={name}
                src="/editor/workspace.html"
                onLoad={async (event) => {
                    const target = event.currentTarget.contentWindow as WorkspaceWindow | null;
                    if (!target?.startSolution) return setFailed(true);
                    try {
                        await target.startSolution(solution(id, name, base, base.startsWith('/api/v1/solutions/')));
                    } catch {
                        setFailed(true);
                    }
                }}
            />
        </>
    );
}
