import { useQuery } from '@tanstack/react-query';
import * as core from '@xlonglink/core/ui';
import { type ComponentProps, useContext } from 'react';

import { RequestContext } from './capabilities';

function useBinaryQuery(src: string | undefined) {
    const request = useContext(RequestContext);

    return useQuery({
        queryKey: ['api', src, 'binary'],
        enabled: src !== undefined,
        queryFn: async () => {
            if (src === undefined || !request) throw new Error('File preview unavailable');
            const body = await request(src, { binary: true });
            if (!(body instanceof Blob)) throw new Error('File preview unavailable');
            return body;
        },
        retry: false,
        gcTime: 0,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false
    });
}

function useImageSource(src = '') {
    const local = src.startsWith('data:image/') || src.startsWith('blob:');
    const { data, isError } = useBinaryQuery(local || src === '' ? undefined : src);
    if (local) return src;
    if (src === '' || isError) return null;
    if (data) return data.type.startsWith('image/') ? data : null;
}

export function Image({ src, ...props }: Omit<ComponentProps<typeof core.Image>, 'src'> & { src: string }) {
    const source = useImageSource(src ?? '');
    return <core.Image {...props} src={source} />;
}

export function Logo({
    src,
    darkSrc,
    ...props
}: Omit<ComponentProps<typeof core.Logo>, 'src' | 'darkSrc' | 'loading'> & {
    src?: string | null;
    darkSrc?: string | null;
}) {
    const source = useImageSource(src?.trim());
    const darkSource = useImageSource(darkSrc?.trim());
    return <core.Logo {...props} loading={source === undefined} src={source} darkSrc={darkSource} />;
}

export function FileViewer({
    src,
    ...props
}: Pick<ComponentProps<typeof core.FileViewer>, 'title' | 'fit'> & { src: string }) {
    const { data, error } = useBinaryQuery(src);
    return <core.FileViewer {...props} file={data} error={error} />;
}
