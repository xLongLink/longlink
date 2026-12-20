import { useAction } from '@/platform/hooks/use-action';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Stack, Button, Dialog } from '@xlonglink/core/ui';

export function MembershipConfirmation({
    title,
    description,
    actionLabel,
    destructive,
    onClose,
    onConfirm
}: {
    title: string;
    description: string;
    actionLabel: string;
    destructive: boolean;
    onClose: () => void;
    onConfirm: () => Promise<void>;
}) {
    const { isPending: pending, inFlight, run } = useAction();

    const footer = (
        <>
            <Button type="button" variant="outline" disabled={pending && destructive} onClick={onClose}>
                Cancel
            </Button>
            <Button
                type="button"
                variant={destructive ? 'destructive' : 'primary'}
                disabled={pending}
                aria-busy={pending || undefined}
                onClick={() => run(onConfirm)}
            >
                {actionLabel}
            </Button>
            <span role="status" className="sr-only">
                {pending ? 'Loading' : ''}
            </span>
        </>
    );

    if (destructive) {
        return (
            <AlertDialog.Root
                open
                onOpenChange={(nextOpen) => {
                    if (!nextOpen && !pending && !inFlight.current) onClose();
                }}
            >
                <AlertDialog.Portal>
                    <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
                    <AlertDialog.Popup className="fixed left-1/2 top-1/2 z-50 grid w-[calc(100%-2rem)] max-w-md -translate-1/2 gap-4 rounded-xl border bg-background p-6 shadow-lg">
                        <AlertDialog.Title className="font-semibold">{title}</AlertDialog.Title>
                        <AlertDialog.Description className="text-sm text-muted-foreground">
                            {description}
                        </AlertDialog.Description>

                        <Stack direction="horizontal" wrap="wrap" justify="end" gap={2}>
                            {footer}
                        </Stack>
                    </AlertDialog.Popup>
                </AlertDialog.Portal>
            </AlertDialog.Root>
        );
    }

    return (
        <Dialog
            open
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose();
            }}
            title={title}
            description={description}
            footer={footer}
        />
    );
}
