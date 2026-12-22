import { useConfirm } from '@xlonglink/core/hooks';
import { Button } from '@xlonglink/core/ui';

import { api } from '@/lib/api';

interface DeleteResourceProps {
    title: string;
    description: string;
    path: string;
    onClose: () => void;
    invalidate: () => Promise<void>;
}

export function DeleteResource({ title, description, path, onClose, invalidate }: DeleteResourceProps) {
    const confirm = useConfirm();
    return (
        <Button
            type="button"
            variant="destructive"
            onClick={() => {
                onClose();
                confirm({
                    title,
                    description,
                    actionLabel: 'Delete',
                    actionVariant: 'destructive',
                    onAction: async () => {
                        await api.delete(path);
                        await invalidate();
                    }
                });
            }}
        >
            Delete
        </Button>
    );
}
