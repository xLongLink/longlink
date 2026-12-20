import { RefreshCw } from 'lucide-react';
import { ApiBoundary } from '@/components/api';
import { Snippet } from '@/components/ui/snippet';
import { LoadingStatus } from '@/components/ui/utils';
import { Box, Stack, Button, Dialog } from '@xlonglink/core/ui';
import { useSolutionLogs } from '@/platform/hooks/use-organization-solutions';

export function SolutionLogsDialog({ solutionId, onClose }: { solutionId: string; onClose: () => void }) {
    return (
        <Dialog
            open
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            title="Solution logs"
            size="lg"
        >
            <ApiBoundary key={solutionId}>
                <SolutionLogs solutionId={solutionId} onClose={onClose} />
            </ApiBoundary>
        </Dialog>
    );
}

function SolutionLogs({ solutionId, onClose }: { solutionId: string; onClose: () => void }) {
    const { data: logs, isFetching, refetch } = useSolutionLogs(solutionId);

    return (
        <Stack>
            <Box maxHeight="60vh" overflow="auto" role="region" aria-label="Deployment logs" tabIndex={0}>
                <Snippet code={logs.join('\n')} showLineNumbers wrap />
            </Box>
            <Stack direction="horizontal" gap={2} justify="between" wrap="wrap">
                <Button variant="ghost" onClick={onClose}>
                    Close
                </Button>
                <Button
                    variant="outline"
                    disabled={isFetching}
                    aria-busy={isFetching || undefined}
                    onClick={() => {
                        // Join an active refresh; the query cache reports failures.
                        void refetch({ cancelRefetch: false });
                    }}
                >
                    <RefreshCw size="1rem" aria-hidden="true" />
                    Refresh logs
                </Button>
                <LoadingStatus pending={isFetching} />
            </Stack>
        </Stack>
    );
}
