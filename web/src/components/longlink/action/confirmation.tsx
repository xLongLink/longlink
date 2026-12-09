import { CircleX } from 'lucide-react';
import { ReportedError } from '@/lib/reported';
import { Button } from '@/components/shadcn/button';
import { DialogActivityContext } from '@/lib/view-capabilities';
import { Alert, AlertDescription } from '@/components/reui/alert';
import { useConfirmAction } from '@/lib/hooks/use-confirm-action';
import { ConfirmationContext, type ConfirmationOptions } from '@/lib/confirmation';
import { use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle
} from '@/components/shadcn/alert-dialog';

/** Owns confirmation rendering and retains failed actions for retry. */
export function ConfirmationProvider({ children }: { children: ReactNode }) {
    const [confirmation, setConfirmation] = useState<{ options: ConfirmationOptions; error: string | null } | null>(
        null
    );
    const { isPending, inFlight: pending, run } = useConfirmAction();
    const activity = use(DialogActivityContext);
    const cancel = useRef<HTMLButtonElement>(null);
    const open = confirmation !== null;

    // Coordinate the sandbox frame for exactly the rendered modal's lifetime.
    useEffect(() => {
        if (!open) return;
        activity?.(true);

        return () => activity?.(false);
    }, [activity, open]);

    // A running server operation cannot be canceled by dismissing or replacing its dialog.
    const show = useCallback(
        (next: ConfirmationOptions) => {
            if (pending.current) return;
            setConfirmation({ options: next, error: null });
        },
        [pending]
    );

    const hide = useCallback(() => {
        if (pending.current) return;
        setConfirmation(null);
    }, [pending]);

    /** Closes only after success and retains failed confirmations for retry. */
    function submit() {
        if (!confirmation) return;
        run(async () => {
            setConfirmation({ ...confirmation, error: null });
            // Scoped request failures are already reported by the host.
            try {
                await confirmation.options.onAction();
                setConfirmation(null);
            } catch (failure) {
                if (!(failure instanceof ReportedError)) {
                    setConfirmation({
                        ...confirmation,
                        error: failure instanceof Error ? failure.message : 'The action failed. Please try again.'
                    });
                }
            }
        });
    }

    return (
        <ConfirmationContext value={show}>
            {children}
            {confirmation && (
                <AlertDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) hide();
                    }}
                >
                    <AlertDialogContent
                        className="overflow-auto"
                        style={{ maxHeight: 'calc(100dvh - var(--spacing) * 20)' }}
                        initialFocus={cancel}
                        aria-busy={isPending || undefined}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <AlertDialogHeader>
                            <AlertDialogTitle>{confirmation.options.title}</AlertDialogTitle>
                            {confirmation.options.description && (
                                <AlertDialogDescription>{confirmation.options.description}</AlertDialogDescription>
                            )}
                            {confirmation.error && (
                                <Alert variant="destructive">
                                    <CircleX aria-hidden="true" />
                                    <AlertDescription className="min-w-0 wrap-anywhere">
                                        {confirmation.error}
                                    </AlertDescription>
                                </Alert>
                            )}
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <Button
                                ref={cancel}
                                type="button"
                                variant="ghost"
                                disabled={isPending}
                                focusableWhenDisabled
                                onClick={hide}
                            >
                                {confirmation.options.cancelLabel ?? 'Cancel'}
                            </Button>
                            <Button
                                type="button"
                                variant={
                                    confirmation.options.actionVariant === 'destructive' ? 'destructive' : 'primary'
                                }
                                disabled={isPending}
                                focusableWhenDisabled
                                aria-busy={isPending || undefined}
                                onClick={submit}
                            >
                                {confirmation.options.actionLabel}
                            </Button>
                            <span role="status" className="sr-only">
                                {isPending ? 'Loading' : ''}
                            </span>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
        </ConfirmationContext>
    );
}
