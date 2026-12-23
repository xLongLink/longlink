import { useConfirm } from '@xlonglink/core/hooks';
import { Badge, Button, Dialog, Stack, Text } from '@xlonglink/core/ui';
import type { ReactNode } from 'react';

import { api } from '@/lib/api';

export interface Metadata<Row> {
    title: string;
    details: (row: Row) => Record<string, ReactNode>;
    deletion?: { title: string; description: (row: Row) => string };
}

interface MetadataDialogProps<Row> {
    row: Row;
    metadata: Metadata<Row>;
    path: string;
    onClose: () => void;
    invalidate: () => Promise<void>;
}

export function MetadataStatus({ status }: { status: string }) {
    return <Badge variant={status === 'failed' ? 'destructive' : 'secondary'}>{status}</Badge>;
}

export function MetadataDialog<Row>({ row, metadata, path, onClose, invalidate }: MetadataDialogProps<Row>) {
    const confirm = useConfirm();
    const { title, details, deletion } = metadata;

    function deleteResource() {
        if (!deletion) return;
        onClose();
        confirm({
            title: deletion.title,
            description: deletion.description(row),
            actionLabel: 'Delete',
            actionVariant: 'destructive',
            onAction: async () => {
                await api.delete(path);
                await invalidate();
            }
        });
    }

    return (
        <Dialog
            open
            title={title}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            footer={
                deletion && (
                    <Button type="button" variant="destructive" onClick={deleteResource}>
                        Delete
                    </Button>
                )
            }
        >
            <Stack gap={2}>
                {Object.entries(details(row)).map(([label, value]) =>
                    value == null || value === '' ? null : (
                        <Text key={label}>
                            <Text weight="bold">{label}</Text> {value}
                        </Text>
                    )
                )}
            </Stack>
        </Dialog>
    );
}
