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
                <ConfirmationDialog
                    options={confirmation.options}
                    isPending={isPending}
                    error={confirmation.error}
                    onCancel={hide}
                    onAction={submit}
                />
            )}
        </ConfirmationContext>
    );
}

/** Presents scoped confirmations without the fixed frame used by general View dialogs. */
function ConfirmationDialog({
    options,
    isPending,
    error,
    onCancel,
    onAction
}: {
    options: ConfirmationOptions;
    isPending: boolean;
    error: string | null;
    onCancel: () => void;
    onAction: () => void;
}) {
    const activity = use(DialogActivityContext);
    const cancel = useRef<HTMLButtonElement>(null);

    // Coordinate the sandbox frame for exactly the rendered modal's lifetime.
    useEffect(() => {
        activity?.(true);

        return () => activity?.(false);
    }, [activity]);

    // Keep focus on the least destructive action and block dismissal during the request.
    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open) onCancel();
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
                    <AlertDialogTitle>{options.title}</AlertDialogTitle>
                    {options.description && <AlertDialogDescription>{options.description}</AlertDialogDescription>}
                    {error && (
                        <Alert variant="destructive">
                            <CircleX aria-hidden="true" />
                            <AlertDescription className="min-w-0 wrap-anywhere">{error}</AlertDescription>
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
                        onClick={onCancel}
                    >
                        {options.cancelLabel ?? 'Cancel'}
                    </Button>
                    <Button
                        type="button"
                        variant={options.actionVariant === 'destructive' ? 'destructive' : 'primary'}
                        disabled={isPending}
                        focusableWhenDisabled
                        aria-busy={isPending || undefined}
                        onClick={onAction}
                    >
                        {options.actionLabel}
                    </Button>
                    <span role="status" className="sr-only">
                        {isPending ? 'Loading' : ''}
                    </span>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
