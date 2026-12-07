import { useObjectUrl } from '../hooks/use-object-url';
import { useBinaryQuery } from '@/lib/hooks/use-binary-query';

export function useImageResource(src?: string) {
    const local = src?.startsWith('data:image/') || src?.startsWith('blob:');
    const { data, isError } = useBinaryQuery(local ? undefined : src);
    const body = !local && src !== undefined && data?.type.startsWith('image/') ? data : undefined;
    const url = useObjectUrl(body);

    return { body, src: local ? src : url, unavailable: src === undefined || isError || !!(data && !local && !body) };
}
