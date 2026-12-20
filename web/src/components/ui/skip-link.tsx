import type { RefObject } from 'react';

export function SkipLink({
    destinationId,
    mainRef
}: {
    destinationId: string;
    mainRef: RefObject<HTMLElement | null>;
}) {
    return (
        <a
            className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-[9999] focus:bg-card focus:px-4 focus:py-2 focus:whitespace-nowrap focus:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            href={`#${destinationId}`}
            onClick={() => mainRef.current?.focus()}
        >
            Skip to content
        </a>
    );
}
