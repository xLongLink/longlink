import { Button, Dialog } from '@xlonglink/core/ui';

import { useAction } from '@/platform/hooks/use-action';

interface MembershipConfirmationProps {
    title: string;
    description: string;
    actionLabel: string;
    destructive: boolean;
    onClose: () => void;
    onConfirm: () => Promise<void>;
}

export function MembershipConfirmation({
    title,
    description,
    actionLabel,
    destructive,
    onClose,
    onConfirm
}: MembershipConfirmationProps) {
    const { isPending: pending, inFlight, run } = useAction();
    const locked = destructive && pending;

    function close() {
        if (!destructive || !inFlight.current) onClose();
    }

    const footer = (
        <>
            <Button type="button" variant="outline" disabled={locked} onClick={close}>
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
        </>
    );

    return (
        <Dialog
            open
            size="sm"
            role={destructive ? 'alertdialog' : 'dialog'}
            dismissible={!locked}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) close();
            }}
            title={title}
            description={description}
            footer={footer}
        />
    );
}
