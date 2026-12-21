import { Box } from '@xlonglink/core/ui';
import { Snippet } from '@/components/ui/snippet';

export function DeploymentLogOutput({ logs, wrap }: { logs: string[]; wrap?: boolean }) {
    return (
        <Box maxHeight="60vh" overflow="auto" role="region" aria-label="Deployment logs" tabIndex={0}>
            <Snippet code={logs.join('\n')} showLineNumbers wrap={wrap} />
        </Box>
    );
}
