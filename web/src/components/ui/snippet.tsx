import { Clipboard, Check, X } from 'lucide-react';
import { useEffect, useState, type ComponentProps } from 'react';
import { Button, CodeBlock, Item, Stack } from '@xlonglink/core/ui';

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
        <Stack direction="horizontal" align="start" gap={2}>
            <Item size="fill">
                <CodeBlock {...props} />
            </Item>
            <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label={status}
                title={status}
                onClick={() => {
                    void copy();
                }}
            >
                <Icon aria-hidden="true" />
            </Button>
        </Stack>
    );
}
