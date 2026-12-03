import { useAction } from '@/platform/hooks/use-action';
import { Button } from '@/components/longlink/action/button';
import { Dialog } from '@/components/longlink/layout/dialog';
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '@/components/shadcn/alert-dialog';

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
            <AlertDialog
                open
                onOpenChange={(nextOpen) => {
                    if (!nextOpen && !pending && !inFlight.current) onClose();
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{title}</AlertDialogTitle>
                        <AlertDialogDescription>{description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>{footer}</AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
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
