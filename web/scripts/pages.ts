import { siteUrl } from '@/site';

const legalPages = [
    { url: '/terms', title: 'Terms of Service' },
    { url: '/privacy', title: 'Privacy Policy' },
    { url: '/impressum', title: 'Impressum' }
];
const links = legalPages.map((page) => `<a href="${page.url}/">${page.title}</a>`).join('');

function document(path: string, title: string, body: string) {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${Bun.escapeHTML(title)}</title><link rel="canonical" href="${siteUrl}${path}/">
<link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/site.css"></head>
<body><header><a href="/">LongLink</a><a href="https://github.com/xLongLink/longlink/tree/main/docs">Docs</a><a href="/pricing/">Pricing</a><a href="/login">Sign in</a></header>
${body}<footer><a href="/editor/">Editor</a>${links}</footer></body></html>`;
}

export async function pages() {
    const result = new Map<string, string>();
    result.set('', document('', 'LongLink', await Bun.file('src/index.html').text()));
    result.set(
        '/pricing',
        document(
            '/pricing',
            'Pricing | LongLink',
            `<main><article><h1>Pricing</h1>
        <p>Billed per organization each month.</p><ul><li>CPU: CHF 10 per vCPU</li><li>RAM: CHF 5 per GiB</li><li>Storage: CHF 0.01 per GiB</li></ul>
        <a href="mailto:info@longlink.dev">Contact us for an estimate</a></article></main>`
        )
    );
    for (const { url, title } of legalPages) {
        const body = await Bun.file(`src/platform/routes/legal${url}.html`).text();
        result.set(url, document(url, title, `<main><article>${body}</article></main>`));
    }
    return result;
}

export const missing = document('/404', 'Page not found', `<main><h1>Page not found</h1><a href="/">Home</a></main>`);
