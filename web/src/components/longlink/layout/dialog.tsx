import { cn } from 'cn';
import { use, useEffect } from 'react';
import * as dialog from '@/components/shadcn/dialog';
import { DialogActivityContext } from '@/lib/view-capabilities';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

const sizes = { sm: 'w-md', md: 'w-xl', lg: 'h-140 w-240', full: 'h-[95dvh] w-[95dvw]' };

function DialogPopup({ open, ...props }: ComponentProps<'div'> & { open: boolean }) {
    const activity = use(DialogActivityContext);

    useEffect(() => {
        if (!open || !activity) return;
        activity(true);

        return () => activity(false);
    }, [open, activity]);

    return <div {...props} />;
}

/** Owns modal layout and dismissal while retaining native focus and isolated-host coordination. */
export function Dialog({
    open,
    defaultOpen,
    onOpenChange,
    title,
    size = 'md',
    layout = 'default',
    description,
    trigger,
    footer,
    children,
    dismissible = true
}: Pick<ComponentProps<typeof dialog.Dialog>, 'open' | 'defaultOpen' | 'onOpenChange'> & {
    title: string;
    size?: keyof typeof sizes;
    layout?: 'default' | 'custom';
    description?: string;
    trigger?: ReactElement;
    footer?: ReactNode;
    children?: ReactNode;
    dismissible?: boolean;
}) {
    if (!Object.hasOwn(sizes, size)) throw new Error('Dialog size must be sm, md, lg, or full.');
    if (layout !== 'default' && layout !== 'custom') throw new Error('Dialog layout must be default or custom.');
    const standard = layout === 'default';
    const hasBody = children != null && children !== false;

    return (
        <dialog.Dialog
            open={open}
            defaultOpen={defaultOpen}
            disablePointerDismissal={!dismissible}
            onOpenChange={(nextOpen, details) => {
                if (!nextOpen && !dismissible) {
                    details.cancel();
                    return;
                }

                onOpenChange?.(nextOpen, details);
            }}
        >
            {trigger && <dialog.DialogTrigger render={trigger} />}
            <dialog.DialogContent
                render={(props, state) => <DialogPopup {...props} open={state.open} />}
                showCloseButton={dismissible}
                className={cn(
                    'flex min-h-0 max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden! p-0 sm:max-w-[calc(100dvw-2rem)]',
                    sizes[size]
                )}
            >
                <dialog.DialogHeader
                    className={cn(
                        standard ? 'shrink-0 p-4' : 'sr-only',
                        standard && hasBody && 'pb-0',
                        standard && dismissible && 'pr-12'
                    )}
                >
                    <dialog.DialogTitle>{title}</dialog.DialogTitle>
                    {description && <dialog.DialogDescription>{description}</dialog.DialogDescription>}
                </dialog.DialogHeader>
                {hasBody && (
                    <div data-slot="dialog-body" className={cn('min-h-0 flex-auto overflow-auto', standard && 'p-4')}>
                        {children}
                    </div>
                )}
                {footer != null && footer !== false && (
                    <dialog.DialogFooter className="m-0 mt-auto shrink-0">{footer}</dialog.DialogFooter>
                )}
            </dialog.DialogContent>
        </dialog.Dialog>
    );
}
