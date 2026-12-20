import { cn } from '@/lib/classes';
import type { ReactNode } from 'react';

/** Pins the card surface to the viewport while its content scrolls with the document. */
export default function Content({
    children,
    toolbar,
    flushStart = false
}: {
    children: ReactNode;
    toolbar?: ReactNode;
    flushStart?: boolean;
}) {
    return (
        <div
            className="shell-content relative isolate grid min-h-(--shell-height) min-w-0 grid-cols-[minmax(0,1fr)]"
            data-toolbar={toolbar ? true : undefined}
        >
            <div
                aria-hidden="true"
                className={cn(
                    'pointer-events-none sticky top-0 z-0 col-start-1 row-start-1 h-(--shell-height) self-start bg-background p-2',
                    flushStart && 'pl-0'
                )}
            >
                <div className="h-full rounded-xl bg-card" />
            </div>
            <div
                className={cn(
                    'relative z-10 col-start-1 row-start-1 flex min-w-0 flex-col self-start p-2',
                    flushStart && 'pl-0'
                )}
            >
                {toolbar && (
                    <div className="sticky top-2 z-20 flex h-(--platform-toolbar-height) shrink-0 flex-col justify-center rounded-t-xl bg-card text-muted-foreground">
                        {toolbar}
                    </div>
                )}
                {children}
            </div>
            <div
                aria-hidden="true"
                className={cn(
                    'pointer-events-none sticky top-0 z-20 col-start-1 row-start-1 h-(--shell-height) self-start rounded-[calc(var(--radius-xl)+var(--spacing)*2)] border-8 border-background',
                    flushStart && 'border-l-0'
                )}
            />
        </div>
    );
}
