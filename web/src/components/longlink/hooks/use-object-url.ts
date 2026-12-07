import { useEffect, useState } from 'react';

export function useObjectUrl(body?: Blob) {
    const [resource, setResource] = useState<{ body?: Blob; url?: string }>();

    useEffect(() => {
        const url = body ? URL.createObjectURL(body) : undefined;
        // oxlint-disable-next-line react/set-state-in-effect -- Publish the URL owned by this effect's lifetime.
        setResource({ body, url });
        return () => {
            if (url) URL.revokeObjectURL(url);
        };
    }, [body]);

    return resource?.body === body ? resource?.url : undefined;
}
