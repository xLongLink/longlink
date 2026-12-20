import * as core from '@xlonglink/core/ui';
import type { ComponentProps } from 'react';
import { useBinaryQuery } from './hooks/use-binary-query';

function useImageSource(source?: string | null) {
    const src = source ?? '';
    const local = src.startsWith('data:image/') || src.startsWith('blob:');
    const { data, isError } = useBinaryQuery(local || src === '' ? undefined : src);
    if (local) return src;
    if (src === '' || isError) return null;
    if (data) return data.type.startsWith('image/') ? data : null;
}

export function Image({ src, ...props }: Omit<ComponentProps<typeof core.Image>, 'src'> & { src: string }) {
    const source = useImageSource(src);
    return <core.Image {...props} src={source} />;
}

export function Logo({
    src,
    ...props
}: Omit<ComponentProps<typeof core.Logo>, 'src' | 'loading'> & { src?: string | null }) {
    const source = useImageSource(src?.trim());
    return <core.Logo {...props} loading={source === undefined} src={source} />;
}

export function FileViewer({
    src,
    ...props
}: Pick<ComponentProps<typeof core.FileViewer>, 'title' | 'fit'> & { src: string }) {
    const { data, error } = useBinaryQuery(src);
    return <core.FileViewer {...props} file={data} error={error} />;
}
