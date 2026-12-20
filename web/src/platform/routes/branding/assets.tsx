import { useRef, useState } from 'react';
import { Stack } from '@xlonglink/core/ui';
import { Snippet } from '@/components/ui/snippet';
import { Logo, Wordmark } from '@xlonglink/core/brand';
import { PublicArticle } from '@/components/layouts/article';

const article = {
    description: 'LongLink logos, wordmarks, and illustrated brand assets.',
    toc: [
        { id: 'brand-assets', label: 'Brand assets', level: 1 },
        { id: 'logo', label: 'Logo', level: 2 },
        { id: 'wordmark', label: 'Wordmark', level: 2 },
        { id: 'images', label: 'Images', level: 2 }
    ],
    lastUpdated: '2026-12-17',
    editUrl: 'https://github.com/xLongLink/longlink/edit/main/web/src/platform/routes/branding/assets.tsx',
    title: 'Brand assets | LongLink Branding'
};

/** Rasterize the vector directly at the requested resolution. */
async function rasterize(svg: Blob, width: number, height: number) {
    const image = new Image();
    const url = URL.createObjectURL(svg);
    try {
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.drawImage(image, 0, 0);
        return await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed'))), 'image/png');
        });
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** Export the same artwork shown in the preview, without its page styles. */
function BrandAsset({ asset, mode }: { asset: 'logo' | 'wordmark'; mode: 'light' | 'dark' }) {
    const preview = useRef<HTMLDivElement>(null);
    const logo = asset === 'logo';
    const [width, setWidth] = useState(logo ? 1024 : 1939);
    const [failed, setFailed] = useState(false);
    const name = `longlink-${asset}-${mode}`;

    async function download(format: 'svg' | 'png') {
        const source = preview.current?.querySelector('svg');
        if (!source) return;
        setFailed(false);
        try {
            const svg = source.cloneNode(true);
            if (!(svg instanceof Element)) throw new Error('Unable to clone the logo');
            const box = source.viewBox.baseVal;
            const size = format === 'png' ? width : box.width;
            const height = Math.round((size * box.height) / box.width);
            svg.removeAttribute('class');
            svg.setAttribute('width', String(size));
            svg.setAttribute('height', String(height));
            const vector = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
            const file = format === 'png' ? await rasterize(vector, size, height) : vector;
            const link = document.createElement('a');
            link.href = URL.createObjectURL(file);
            link.download = format === 'png' ? `${name}-${size}x${height}.png` : `${name}.svg`;
            link.click();
            window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch {
            setFailed(true);
        }
    }

    return (
        <figure className="m-0 flex w-full max-w-80 min-w-0 flex-col gap-2">
            <div
                ref={preview}
                className={`brand-assets-preview flex w-full items-center justify-center bg-card ${logo ? '' : 'p-8'}`}
                data-theme={mode}
            >
                {logo ? (
                    <Logo className="h-auto w-full" fill={mode === 'light' ? '#111' : '#fff'} />
                ) : (
                    <Wordmark className="h-6 w-auto" fill={mode === 'light' ? '#000' : '#fff'} />
                )}
            </div>
            <figcaption className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground [&_button]:cursor-pointer [&_button:hover]:underline">
                <span className="mr-auto">{mode === 'light' ? 'Light mode' : 'Dark mode'}</span>
                <button
                    type="button"
                    onClick={() => {
                        void download('svg');
                    }}
                    aria-label={`Download ${mode} ${asset} SVG`}
                >
                    SVG
                </button>
                {logo && (
                    <a href={`/${name}.ico`} download={`${name}.ico`} aria-label={`Download ${mode} logo ICO`}>
                        ICO
                    </a>
                )}
                <select
                    className="rounded border bg-background px-1 py-0.5 text-foreground"
                    aria-label={`${mode} ${asset} PNG width`}
                    value={width}
                    onChange={(event) => setWidth(Number(event.target.value))}
                >
                    {(logo ? [64, 128, 256, 512, 1024, 2048, 4096] : [256, 512, 1024, 1939, 2048, 4096]).map((size) => (
                        <option key={size} value={size}>
                            {size} px
                        </option>
                    ))}
                </select>
                <button
                    type="button"
                    onClick={() => {
                        void download('png');
                    }}
                    aria-label={`Download ${mode} ${asset} PNG`}
                >
                    PNG
                </button>
                {failed && <span role="alert">Download failed. Try again.</span>}
            </figcaption>
        </figure>
    );
}

/** Presents the LongLink logo and downloadable brand assets. */
export default function Assets() {
    // Keep the article shell: 260px navigation, 720px prose, 224px outline, and 320px logo previews.
    return (
        <PublicArticle article={article}>
            <Stack as="section" gap={4}>
                <h1
                    className="m-0 font-sans text-4xl leading-(--text-4xl--line-height) font-semibold text-foreground"
                    id="brand-assets"
                >
                    Brand assets
                </h1>
                <h2
                    className="m-0 font-sans text-3xl leading-(--text-3xl--line-height) font-semibold text-foreground"
                    id="logo"
                >
                    Logo
                </h2>
                <Stack direction="horizontal" wrap="wrap" gap={4}>
                    {(['light', 'dark'] as const).map((mode) => (
                        <BrandAsset key={mode} asset="logo" mode={mode} />
                    ))}
                </Stack>
            </Stack>
            <Stack as="section" gap={4}>
                <h2
                    className="m-0 font-sans text-3xl leading-(--text-3xl--line-height) font-semibold text-foreground"
                    id="wordmark"
                >
                    Wordmark
                </h2>
                <Stack direction="horizontal" wrap="wrap" gap={4}>
                    {(['light', 'dark'] as const).map((mode) => (
                        <BrandAsset key={mode} asset="wordmark" mode={mode} />
                    ))}
                </Stack>
            </Stack>
            <Stack as="section" gap={4}>
                <h2
                    className="m-0 font-sans text-3xl leading-(--text-3xl--line-height) font-semibold text-foreground"
                    id="images"
                >
                    Images
                </h2>
                <Snippet
                    code={`<style>
  Minimalist monochrome technical sketch matching the reference. Thin white pencil/chalk lines, slightly rough and grainy, with imperfect hand-drawn contours, sparse construction lines, and very light hatching. Simple geometric forms, strong silhouettes, lots of negative space. Fully transparent background. No color, text, gradients, shadows, photorealism, or dense detail.
</style>`}
                    wrap
                />
            </Stack>
        </PublicArticle>
    );
}
