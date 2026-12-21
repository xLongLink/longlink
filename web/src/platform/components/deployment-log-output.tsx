import { Box, CodeBlock } from '@xlonglink/core/ui';

export function DeploymentLogOutput({ logs, wrap }: { logs: string[]; wrap?: boolean }) {
    return (
        <Box maxHeight="60vh" overflow="auto" role="region" aria-label="Deployment logs" tabIndex={0}>
            <CodeBlock code={logs.join('\n')} copyable showLineNumbers wrap={wrap} />
        </Box>
    );
}
