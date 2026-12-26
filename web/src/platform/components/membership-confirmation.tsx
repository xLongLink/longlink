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
    const confirmation = useAction(onConfirm);
    const locked = destructive && confirmation.isPending;

    function close() {
        if (!destructive || !confirmation.inFlight.current) onClose();
    }

    const footer = (
        <>
            <Button type="button" variant="outline" disabled={locked} onClick={close}>
                Cancel
            </Button>
            <Button
                type="button"
                variant={destructive ? 'destructive' : 'primary'}
                disabled={confirmation.isPending}
                aria-busy={confirmation.isPending || undefined}
                onClick={confirmation.run}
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
