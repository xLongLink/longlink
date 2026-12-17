import { Wordmark as BrandWordmark } from '@xlonglink/core/react';

/** Match the navigation typography in both themes. */
export function Wordmark() {
    return (
        <span className="inline-flex align-middle text-2xl leading-none">
            <BrandWordmark className="h-lh w-auto max-w-none fill-black dark:fill-white" />
        </span>
    );
}
