import { cn } from 'cn';
import { useState, type ComponentProps } from 'react';
import { Skeleton } from '@/components/shadcn/skeleton';
import { useMergedRefs } from '@base-ui/utils/useMergedRefs';
import { AspectRatio } from '@/components/shadcn/aspect-ratio';
import { useImageBody, useImageResource } from './use-image-resource';

type ImageProps = Omit<ComponentProps<'img'>, 'src' | 'alt'> & {
    /** Scoped Solution image path, or an image data/blob URL. */
    src: string;
    /** Accessible description of the photo. */
    alt: string;
    /** Optional frame ratio; omitted images retain their intrinsic proportions. */
    ratio?: number;
    srcSet?: never;
    srcset?: never;
    children?: never;
    dangerouslySetInnerHTML?: never;
};

/** Resolves images through the isolated runtime's scoped file capability. */
export function Image(props: ImageProps) {
    return <ImageContent key={props.src} {...props} />;
}

function ImageContent({
    src,
    alt,
    ratio,
    className,
    onError,
    ref,
    srcSet: _srcSet,
    srcset: _srcset,
    children: _children,
    dangerouslySetInnerHTML: _html,
    ...props
}: ImageProps) {
    const { src: localSrc, body, unavailable } = useImageResource(src);
    const image = useImageBody(body);
    const mergedRef = useMergedRefs(image, ref);
    const [broken, setBroken] = useState<Blob | string>();

    // Keep framing opt-in and prevent native source overrides from bypassing the host.
    const content =
        unavailable || (broken !== undefined && broken === (body ?? localSrc)) ? (
            <div
                className="flex size-full items-center justify-center text-sm text-muted-foreground"
                role="status"
                aria-label={alt ? `${alt}: Photo unavailable` : undefined}
            >
                Photo unavailable
            </div>
        ) : localSrc === undefined && body === undefined ? (
            <Skeleton className={ratio === undefined ? 'h-24 w-full' : 'size-full'} aria-hidden="true" />
        ) : (
            <img
                {...props}
                ref={mergedRef}
                src={localSrc}
                alt={alt}
                className={cn(ratio === undefined ? 'h-auto max-w-full' : 'size-full object-cover', className)}
                onError={(event) => {
                    setBroken(body ?? localSrc);
                    onError?.(event);
                }}
            />
        );

    return ratio === undefined ? (
        content
    ) : (
        <AspectRatio ratio={ratio} className="overflow-hidden">
            {content}
        </AspectRatio>
    );
}
