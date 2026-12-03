import { useEffect, useRef } from 'react';
import { useBinaryQuery } from '@/lib/hooks/use-binary-query';

export function useImageResource(src?: string) {
    const local = src?.startsWith('data:image/') || src?.startsWith('blob:');
    const { data, isError } = useBinaryQuery(local ? undefined : src);
    const body = !local && src !== undefined && data?.type.startsWith('image/') ? data : undefined;
    const image = useRef<HTMLImageElement>(null);

    useEffect(() => {
        const element = image.current;
        if (!body || !element) return;
        const url = URL.createObjectURL(body);
        element.src = url;

        return () => {
            element.removeAttribute('src');
            URL.revokeObjectURL(url);
        };
    }, [body]);

    if (local || src === undefined) return { src, image, unavailable: src === undefined };

    return { body, image, unavailable: isError || !!(data && !body) };
}
