import type { ReactNode } from 'react';
import { Spinner } from '@xlonglink/core/ui/spinner';
import { Empty } from '@xlonglink/core/views/display/empty';
import { Hatch, Sketch, Stroke } from '@xlonglink/core/react';

/** Renders a full-page loading indicator. */
export function PageLoading({ label }: { label: string }) {
    return (
        <div className="flex min-h-[var(--page-content-height,var(--surface-content-height,100dvh))] min-w-0 items-center justify-center">
            <Spinner aria-label={label} className="motion-reduce:animate-none" />
        </div>
    );
}

/** Renders a full-page unavailable state. */
export function PageError({
    description,
    title,
    children
}: {
    description?: string;
    title: string;
    children?: ReactNode;
}) {
    return (
        <div className="flex min-h-[70dvh] min-w-0 items-center justify-center" role="status" aria-atomic="true">
            <Empty
                title={
                    <>
                        <Sketch aria-hidden="true" viewBox="0 0 180 112" className="mx-auto mb-5 w-40">
                            <Hatch d="M28 81L19 71L45 45L54 54Z M126 58L135 67L161 41L152 31Z" />
                            <Stroke d="M75 66L54 87C33 108 5 79 25 59L46 38Q62 23 76 39M105 46L126 25C147 4 175 33 155 53L134 74Q118 89 104 73" />
                            <Stroke color="amber" d="M89 34L85 15M101 35L109 22M91 78L95 97M79 77L71 90" />
                        </Sketch>
                        <h1 className="text-xl font-semibold">{title}</h1>
                    </>
                }
                description={description}
            >
                {children}
            </Empty>
        </div>
    );
}
