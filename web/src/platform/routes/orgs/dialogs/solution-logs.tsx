import { z } from 'zod';
import { RefreshCw } from 'lucide-react';
import { ApiBoundary } from '@/components/api';
import { Snippet } from '@/components/ui/snippet';
import { apiQueryOptions } from '@/lib/react-query';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Stack, Button, Dialog } from '@xlonglink/core/ui';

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
    const {
        data: logs,
        isFetching,
        refetch
    } = useSuspenseQuery(apiQueryOptions(`/api/v1/solutions/${solutionId}/logs`, z.array(z.string())));

    return (
        <div className="flex flex-col gap-3 h-full">
            <div className="min-h-0 min-w-0 grow">
                <div className="max-h-[60vh] overflow-auto" role="region" aria-label="Deployment logs" tabIndex={0}>
                    <Snippet code={logs.join('\n')} showLineNumbers wrap />
                </div>
            </div>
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
                    <RefreshCw className="size-4" aria-hidden="true" />
                    Refresh logs
                </Button>
                <span role="status" className="sr-only">
                    {isFetching ? 'Loading' : ''}
                </span>
            </Stack>
        </div>
    );
}
