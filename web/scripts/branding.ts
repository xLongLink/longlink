import { logoPath } from '@xlonglink/core/brand';

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <style>
        path { fill: #111; }
        @media (prefers-color-scheme: dark) {
            path { fill: #fff; }
        }
    </style>
    <path d="${logoPath}" />
</svg>`;

export const branding: Record<string, Blob> = { 'favicon.svg': new Blob([favicon], { type: 'image/svg+xml' }) };

for (const mode of ['light', 'dark']) {
    for (const extension of ['svg', 'ico']) {
        const name = `longlink-logo-${mode}.${extension}`;
        branding[name] = Bun.file(await Bun.resolve(`@xlonglink/core/assets/${name}`, import.meta.dir));
    }
}
branding['favicon.ico'] = branding['longlink-logo-light.ico'];
