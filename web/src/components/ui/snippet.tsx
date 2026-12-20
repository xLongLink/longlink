import { Clipboard, Check, X } from 'lucide-react';
import { Button, CodeBlock } from '@xlonglink/core/ui';
import { useEffect, useState, type ComponentProps } from 'react';

const icons = { Copy: Clipboard, Copied: Check, 'Copy failed': X };

export function Snippet(props: ComponentProps<typeof CodeBlock>) {
    const [status, setStatus] = useState<keyof typeof icons>('Copy');
    const Icon = icons[status];

    useEffect(() => {
        if (status === 'Copy') return;
        const timer = window.setTimeout(() => setStatus('Copy'), 2000);
        return () => window.clearTimeout(timer);
    }, [status]);

    async function copy() {
        try {
            await navigator.clipboard.writeText(props.code);
            setStatus('Copied');
        } catch {
            setStatus('Copy failed');
        }
    }

    return (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
            <CodeBlock {...props} />
            <Button type="button" variant="outline" size="icon-sm" aria-label={status} title={status} onClick={copy}>
                <Icon aria-hidden="true" />
            </Button>
        </div>
    );
}
